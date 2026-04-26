use crate::cert;
use crate::error::{AppError, AppResult};
use crate::local_mcp::{self, LocalMcpServerConfig, LocalMcpServersState};
use crate::mobileconfig::{generate_mobileconfig, MobileConfigServer};
use crate::skills::{self, EditablePersonalSkill, SkillDetail, SkillsOverview};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::State;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpServerConfig {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub transport: TransportConfig,
    pub tool_policy: HashMap<String, String>,
    pub assigned_port: Option<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TransportConfig {
    Stdio {
        command: String,
        args: Vec<String>,
        env: HashMap<String, String>,
    },
    Sse {
        url: String,
        headers: HashMap<String, String>,
    },
}

fn default_inference_provider() -> String {
    "gateway".to_string()
}
fn default_inference_gateway_base_url() -> String {
    "https://api.kimi.com/coding/".to_string()
}
fn default_inference_gateway_auth_scheme() -> String {
    "bearer".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub mode: String,
    pub gateway_port: u16,
    pub base_port: u16,
    #[serde(default = "default_inference_provider")]
    pub inference_provider: String,
    #[serde(default = "default_inference_gateway_base_url")]
    pub inference_gateway_base_url: String,
    #[serde(default)]
    pub inference_gateway_api_key: String,
    #[serde(default = "default_inference_gateway_auth_scheme")]
    pub inference_gateway_auth_scheme: String,
    #[serde(default)]
    pub inference_models: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub claude_3p_config_path: Option<String>,
    pub servers: Vec<McpServerConfig>,
}

#[tauri::command]
pub fn list_servers(state: State<'_, AppState>) -> AppResult<Vec<McpServerConfig>> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    Ok(settings.servers.clone())
}

#[tauri::command]
pub fn add_server(
    state: State<'_, AppState>,
    config: McpServerConfig,
) -> AppResult<McpServerConfig> {
    let mut settings = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    let mut config = config;

    // Generate certificate for this server
    cert::generate_server_cert(&config.id)?;

    // Assign port if in individual mode
    if settings.mode == "individual" {
        if let Some(port) = config.assigned_port {
            validate_port(&settings, port, None)?;
        } else {
            config.assigned_port = Some(find_next_port(&settings));
        }
    }

    settings.servers.push(config.clone());
    save_settings(&settings)?;
    Ok(config)
}

#[tauri::command]
pub fn update_server(
    state: State<'_, AppState>,
    id: String,
    config: McpServerConfig,
) -> AppResult<McpServerConfig> {
    let mut settings = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    let mut config = config;
    let idx = settings
        .servers
        .iter()
        .position(|s| s.id == id)
        .ok_or_else(|| AppError::Config(format!("Server not found: {}", id)))?;
    let old_port = settings.servers[idx].assigned_port;

    // Validate or restore port assignment in individual mode.
    if settings.mode == "individual" {
        if let Some(port) = config.assigned_port {
            if Some(port) != old_port {
                validate_port(&settings, port, Some(&id))?;
            }
        } else {
            config.assigned_port = old_port.or_else(|| Some(find_next_port(&settings)));
        }
    }

    settings.servers[idx] = config.clone();
    save_settings(&settings)?;
    Ok(config)
}

#[tauri::command]
pub fn remove_server(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let mut settings = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    settings.servers.retain(|s| s.id != id);
    save_settings(&settings)?;
    Ok(())
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppResult<AppSettings> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    Ok(settings.clone())
}

#[tauri::command]
pub fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> AppResult<AppSettings> {
    let mut current = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    *current = settings.clone();
    save_settings(&current)?;
    Ok(settings)
}

#[tauri::command]
pub fn get_local_mcp_servers(state: State<'_, AppState>) -> AppResult<LocalMcpServersState> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    local_mcp::get_local_mcp_servers_state(&settings)
}

#[tauri::command]
pub fn upsert_local_mcp_server(
    state: State<'_, AppState>,
    previous_key: Option<String>,
    config: LocalMcpServerConfig,
) -> AppResult<LocalMcpServersState> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    local_mcp::upsert_local_mcp_server(&settings, previous_key.as_deref(), config)
}

#[tauri::command]
pub fn remove_local_mcp_server(
    state: State<'_, AppState>,
    key: String,
) -> AppResult<LocalMcpServersState> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    local_mcp::remove_local_mcp_server(&settings, &key)
}

#[tauri::command]
pub fn get_skills_overview() -> AppResult<SkillsOverview> {
    skills::get_skills_overview()
}

#[tauri::command]
pub fn get_skill_detail(skill_id: String) -> AppResult<SkillDetail> {
    skills::get_skill_detail(&skill_id)
}

#[tauri::command]
pub fn upsert_personal_skill(
    previous_slug: Option<String>,
    skill: EditablePersonalSkill,
) -> AppResult<SkillDetail> {
    skills::upsert_personal_skill(previous_slug.as_deref(), skill)
}

#[tauri::command]
pub fn remove_personal_skill(slug: String) -> AppResult<()> {
    skills::remove_personal_skill(&slug)
}

#[tauri::command]
pub fn generate_certificates() -> AppResult<serde_json::Value> {
    let (ca_cert, _) = cert::ensure_root_ca()?;
    Ok(serde_json::json!({
        "caCertPath": ca_cert.to_string_lossy(),
        "trusted": is_ca_trusted().unwrap_or(false),
    }))
}

#[tauri::command]
pub async fn trust_certificate() -> AppResult<()> {
    let (ca_path, _) = cert::ensure_root_ca()?;
    let ca_path_str = ca_path.to_string_lossy().to_string();

    #[cfg(target_os = "macos")]
    {
        let home = dirs::home_dir()
            .ok_or_else(|| AppError::Shell("Could not find home directory".to_string()))?;
        let keychain = home.join("Library/Keychains/login.keychain-db");
        let keychain_str = keychain.to_string_lossy().to_string();

        let ca = ca_path_str.clone();
        let output = tauri::async_runtime::spawn_blocking(move || {
            std::process::Command::new("security")
                .args([
                    "add-trusted-cert",
                    "-r",
                    "trustRoot",
                    "-k",
                    &keychain_str,
                    &ca,
                ])
                .output()
        })
        .await
        .map_err(|e| AppError::Shell(format!("Join error: {}", e)))?
        .map_err(|e| AppError::Shell(format!("Failed to run security: {}", e)))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(AppError::Shell(format!(
                "Failed to trust certificate: {}",
                stderr
            )));
        }
    }

    #[cfg(target_os = "windows")]
    {
        let ca = ca_path_str.clone();
        let output = tauri::async_runtime::spawn_blocking(move || {
            std::process::Command::new("powershell")
                .args(["-Command", &format!(
                    "Import-Certificate -FilePath '{}' -CertStoreLocation Cert:\\LocalMachine\\Root",
                    ca
                )])
                .output()
        })
        .await
        .map_err(|e| AppError::Shell(format!("Join error: {}", e)))?
        .map_err(|e| AppError::Shell(format!("Failed to run powershell: {}", e)))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(AppError::Shell(format!(
                "Failed to trust certificate: {}",
                stderr
            )));
        }
    }

    #[cfg(target_os = "linux")]
    {
        let ca = ca_path_str.clone();
        let output = tauri::async_runtime::spawn_blocking(move || {
            std::process::Command::new("sh")
                .args(["-c", &format!(
                    "sudo cp '{}' /usr/local/share/ca-certificates/claude-desktop-assistant.crt && sudo update-ca-certificates",
                    ca
                )])
                .output()
        })
        .await
        .map_err(|e| AppError::Shell(format!("Join error: {}", e)))?
        .map_err(|e| AppError::Shell(format!("Failed to run sh: {}", e)))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(AppError::Shell(format!(
                "Failed to trust certificate: {}",
                stderr
            )));
        }
    }

    Ok(())
}

#[tauri::command]
pub fn generate_mobileconfig_cmd(state: State<'_, AppState>) -> AppResult<serde_json::Value> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;

    let mut mobile_servers = Vec::new();

    if settings.mode == "gateway" {
        // Gateway mode: single server entry
        let mut tool_policy = HashMap::new();
        for server in &settings.servers {
            if !server.enabled {
                continue;
            }
            for (tool, policy) in &server.tool_policy {
                let prefixed = format!("{}__{}", server.id, tool);
                tool_policy.insert(prefixed, policy.clone());
            }
        }

        mobile_servers.push(MobileConfigServer {
            name: "mcp-gateway".to_string(),
            url: format!("https://127.0.0.1:{}/sse", settings.gateway_port),
            headers: None,
            tool_policy,
        });
    } else {
        // Individual port mode
        for server in &settings.servers {
            if !server.enabled {
                continue;
            }
            if let Some(port) = server.assigned_port {
                let headers = match &server.transport {
                    TransportConfig::Sse { headers, .. } if !headers.is_empty() => {
                        Some(headers.clone())
                    }
                    _ => None,
                };

                mobile_servers.push(MobileConfigServer {
                    name: server.name.clone(),
                    url: format!("https://127.0.0.1:{}/sse", port),
                    headers,
                    tool_policy: server.tool_policy.clone(),
                });
            }
        }
    }

    let plist_xml = generate_mobileconfig(
        &mobile_servers,
        &settings.inference_provider,
        &settings.inference_gateway_base_url,
        &settings.inference_gateway_api_key,
        &settings.inference_gateway_auth_scheme,
        &settings.inference_models,
    )?;

    Ok(serde_json::json!({
        "plist": plist_xml,
        "filename": "claude-desktop-assistant.mobileconfig",
    }))
}

#[tauri::command]
pub async fn start_server(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    id: String,
) -> AppResult<serde_json::Value> {
    let (body, sidecar_port) = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
        let server = settings
            .servers
            .iter()
            .find(|s| s.id == id)
            .ok_or_else(|| AppError::Config(format!("Server not found: {}", id)))?
            .clone();

        let (cert_path, key_path) = cert::generate_server_cert(&server.id)?;
        let port = server
            .assigned_port
            .ok_or_else(|| AppError::Config("No port assigned".to_string()))?;

        let sidecar_port = state
            .sidecar_port
            .lock()
            .map_err(|_| AppError::Proxy("Lock poisoned".to_string()))?
            .ok_or_else(|| AppError::Proxy("Sidecar not running".to_string()))?;

        let body = serde_json::json!({
            "id": server.id,
            "name": server.name,
            "transport": match &server.transport {
                TransportConfig::Stdio { command, args, env } => serde_json::json!({
                    "type": "stdio",
                    "command": command,
                    "args": args,
                    "env": env,
                }),
                TransportConfig::Sse { url, headers } => serde_json::json!({
                    "type": "sse",
                    "url": url,
                    "headers": headers,
                }),
            },
            "port": port,
            "certPath": cert_path.to_string_lossy().to_string(),
            "keyPath": key_path.to_string_lossy().to_string(),
            "toolPolicy": server.tool_policy,
        });

        (body, sidecar_port)
    };

    let client = state.http_client.clone();
    let resp = client
        .post(format!("http://127.0.0.1:{}/api/start", sidecar_port))
        .json(&body)
        .send()
        .await
        .map_err(|e| AppError::Proxy(e.to_string()))?;

    let status = resp.status();
    if !status.is_success() {
        return Err(parse_sidecar_error(resp).await);
    }

    crate::refresh_tray_menu(app);
    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command]
pub async fn stop_server(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    id: String,
) -> AppResult<serde_json::Value> {
    let client = state.http_client.clone();
    let sidecar_port = state
        .sidecar_port
        .lock()
        .map_err(|_| AppError::Proxy("Lock poisoned".to_string()))?
        .ok_or_else(|| AppError::Proxy("Sidecar not running".to_string()))?;

    let resp = client
        .post(format!("http://127.0.0.1:{}/api/stop", sidecar_port))
        .json(&serde_json::json!({ "id": id }))
        .send()
        .await
        .map_err(|e| AppError::Proxy(e.to_string()))?;

    let status = resp.status();
    if !status.is_success() {
        return Err(parse_sidecar_error(resp).await);
    }

    crate::refresh_tray_menu(app);
    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command]
pub async fn get_proxy_status(state: State<'_, AppState>) -> AppResult<serde_json::Value> {
    let client = state.http_client.clone();
    let sidecar_port = state
        .sidecar_port
        .lock()
        .map_err(|_| AppError::Proxy("Lock poisoned".to_string()))?
        .ok_or_else(|| AppError::Proxy("Sidecar not running".to_string()))?;

    let resp = client
        .get(format!("http://127.0.0.1:{}/api/status", sidecar_port))
        .send()
        .await
        .map_err(|e| AppError::Proxy(e.to_string()))?;

    let status = resp.status();
    if !status.is_success() {
        return Ok(serde_json::json!({ "running": false, "servers": [] }));
    }

    let data: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| AppError::Proxy(e.to_string()))?;

    Ok(data)
}

#[tauri::command]
pub async fn get_tool_stats(state: State<'_, AppState>) -> AppResult<serde_json::Value> {
    let client = state.http_client.clone();
    let sidecar_port = match state
        .sidecar_port
        .lock()
        .map_err(|_| AppError::Proxy("Lock poisoned".to_string()))?
        .to_owned()
    {
        Some(port) => port,
        None => return Ok(empty_tool_stats()),
    };

    let resp = match client
        .get(format!("http://127.0.0.1:{}/api/tool-stats", sidecar_port))
        .send()
        .await
    {
        Ok(resp) => resp,
        Err(_) => return Ok(empty_tool_stats()),
    };

    if !resp.status().is_success() {
        return Ok(empty_tool_stats());
    }

    let data: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| AppError::Proxy(e.to_string()))?;

    Ok(data)
}

#[tauri::command]
pub async fn reset_tool_stats(state: State<'_, AppState>) -> AppResult<serde_json::Value> {
    let client = state.http_client.clone();
    let sidecar_port = state
        .sidecar_port
        .lock()
        .map_err(|_| AppError::Proxy("Lock poisoned".to_string()))?
        .ok_or_else(|| AppError::Proxy("Sidecar not running".to_string()))?;

    let resp = client
        .post(format!(
            "http://127.0.0.1:{}/api/tool-stats/reset",
            sidecar_port
        ))
        .send()
        .await
        .map_err(|e| AppError::Proxy(e.to_string()))?;

    let status = resp.status();
    if !status.is_success() {
        return Err(parse_sidecar_error(resp).await);
    }

    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command]
pub fn get_light_mode(state: State<'_, AppState>) -> AppResult<bool> {
    let light_mode = state
        .light_mode
        .lock()
        .map_err(|_| AppError::Config("Lock poisoned".to_string()))?;
    Ok(*light_mode)
}

fn validate_port(settings: &AppSettings, port: u16, exclude_id: Option<&str>) -> AppResult<()> {
    if port == settings.gateway_port {
        return Err(AppError::Config(format!(
            "Port {} is reserved for gateway",
            port
        )));
    }
    for server in &settings.servers {
        if Some(server.id.as_str()) == exclude_id {
            continue;
        }
        if let Some(assigned) = server.assigned_port {
            if assigned == port {
                return Err(AppError::Config(format!(
                    "Port {} is already used by server '{}'",
                    port, server.name
                )));
            }
        }
    }
    Ok(())
}

fn find_next_port(settings: &AppSettings) -> u16 {
    let mut port = settings.base_port;
    let used: std::collections::HashSet<u16> = settings
        .servers
        .iter()
        .filter_map(|s| s.assigned_port)
        .collect();

    while used.contains(&port) || port == settings.gateway_port {
        port += 1;
    }
    port
}

fn get_config_dir() -> AppResult<std::path::PathBuf> {
    let dir = dirs::config_dir()
        .ok_or_else(|| AppError::Io("Could not find config dir".to_string()))?
        .join("mcp-proxy-manager");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn get_settings_path() -> AppResult<std::path::PathBuf> {
    Ok(get_config_dir()?.join("settings.json"))
}

pub fn load_settings() -> AppResult<AppSettings> {
    let path = get_settings_path()?;
    if path.exists() {
        let content = std::fs::read_to_string(&path)?;
        let settings: AppSettings = serde_json::from_str(&content)?;
        Ok(settings)
    } else {
        let default = AppSettings {
            mode: "individual".to_string(),
            gateway_port: 3000,
            base_port: 3001,
            inference_provider: default_inference_provider(),
            inference_gateway_base_url: default_inference_gateway_base_url(),
            inference_gateway_api_key: "".to_string(),
            inference_gateway_auth_scheme: default_inference_gateway_auth_scheme(),
            inference_models: "".to_string(),
            claude_3p_config_path: None,
            servers: Vec::new(),
        };
        save_settings(&default)?;
        Ok(default)
    }
}

fn save_settings(settings: &AppSettings) -> AppResult<()> {
    let path = get_settings_path()?;
    let content = serde_json::to_string_pretty(settings)?;
    std::fs::write(&path, content)?;
    Ok(())
}

fn empty_tool_stats() -> serde_json::Value {
    serde_json::json!({
        "summary": {
            "totalCalls": 0,
            "successCalls": 0,
            "errorCalls": 0,
            "blockedCalls": 0,
            "serverCount": 0,
            "toolCount": 0,
            "updatedAt": serde_json::Value::Null,
        },
        "servers": [],
    })
}

async fn parse_sidecar_error(resp: reqwest::Response) -> AppError {
    let text = resp.text().await.unwrap_or_default();

    if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
        if let Some(message) = value.get("error").and_then(|v| v.as_str()) {
            return AppError::Proxy(message.to_string());
        }
    }

    if text.is_empty() {
        AppError::Proxy("Sidecar returned an unknown error".to_string())
    } else {
        AppError::Proxy(format!("Sidecar error: {}", text))
    }
}

fn is_ca_trusted() -> AppResult<bool> {
    let ca_path = cert::get_ca_cert_path()?;
    if !ca_path.exists() {
        return Ok(false);
    }

    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        let ca_path_str = ca_path.to_string_lossy().to_string();
        let mut verification_targets = Vec::new();

        if let Some(home) = dirs::home_dir() {
            verification_targets.push(
                home.join("Library/Keychains/login.keychain-db")
                    .to_string_lossy()
                    .to_string(),
            );
        }

        verification_targets.push("/Library/Keychains/System.keychain".to_string());

        // Verify the exact certificate file against each keychain instead of only
        // checking for a certificate with the same subject name.
        for keychain in verification_targets {
            if let Ok(output) = Command::new("security")
                .args(["verify-cert", "-c", &ca_path_str, "-k", &keychain])
                .output()
            {
                if output.status.success() {
                    return Ok(true);
                }
            }
        }

        if let Ok(output) = Command::new("security")
            .args(["verify-cert", "-c", &ca_path_str])
            .output()
        {
            if output.status.success() {
                return Ok(true);
            }
        }

        Ok(false)
    }

    #[cfg(not(target_os = "macos"))]
    {
        // Simplified for other platforms
        Ok(false)
    }
}

#[tauri::command]
pub fn set_light_mode(
    _state: State<'_, AppState>,
    app: tauri::AppHandle,
    enabled: bool,
) -> AppResult<()> {
    crate::set_light_mode_enabled(&app, enabled).map_err(AppError::Config)?;
    Ok(())
}
