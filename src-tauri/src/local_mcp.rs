use crate::commands::AppSettings;
use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalMcpServerConfig {
    pub key: String,
    pub command: String,
    pub args: Vec<String>,
    pub env: HashMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnsupportedLocalMcpEntry {
    pub key: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpServersState {
    pub path: String,
    pub path_source: String,
    pub exists: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub servers: Vec<LocalMcpServerConfig>,
    pub unsupported_entries: Vec<UnsupportedLocalMcpEntry>,
}

struct ClaudeConfigDocument {
    root: Map<String, Value>,
    exists: bool,
}

pub fn get_local_mcp_servers_state(settings: &AppSettings) -> AppResult<LocalMcpServersState> {
    let (path, path_source) = resolve_config_path(settings)?;
    let exists = path.exists();

    match load_document(&path)
        .and_then(|document| state_from_document(document, &path, path_source.clone(), None))
    {
        Ok(state) => Ok(state),
        Err(error) => Ok(LocalMcpServersState {
            path: path.to_string_lossy().to_string(),
            path_source,
            exists,
            error: Some(error.to_string()),
            servers: Vec::new(),
            unsupported_entries: Vec::new(),
        }),
    }
}

pub fn upsert_local_mcp_server(
    settings: &AppSettings,
    previous_key: Option<&str>,
    config: LocalMcpServerConfig,
) -> AppResult<LocalMcpServersState> {
    let (path, path_source) = resolve_config_path(settings)?;
    let normalized = normalize_config(config)?;
    let previous_key = previous_key
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);

    let mut document = if path.exists() {
        load_document(&path)?
    } else {
        ClaudeConfigDocument {
            root: default_root(),
            exists: false,
        }
    };
    let mut mcp_servers = get_mcp_servers_map(&document.root)?;

    if previous_key.as_deref() != Some(normalized.key.as_str())
        && mcp_servers.contains_key(&normalized.key)
    {
        return Err(AppError::Config(format!(
            "Local MCP server key already exists: {}",
            normalized.key
        )));
    }

    let existing_value = previous_key
        .as_deref()
        .and_then(|key| mcp_servers.get(key).cloned())
        .or_else(|| mcp_servers.get(&normalized.key).cloned());

    if let Some(previous_key) = previous_key {
        if previous_key != normalized.key {
            mcp_servers.remove(&previous_key);
        }
    }

    let entry_value = build_entry_value(existing_value.as_ref(), &normalized)?;
    mcp_servers.insert(normalized.key.clone(), entry_value);
    document
        .root
        .insert("mcpServers".to_string(), Value::Object(mcp_servers));

    save_document(&path, &document.root)?;
    state_from_document(load_document(&path)?, &path, path_source, None)
}

pub fn remove_local_mcp_server(
    settings: &AppSettings,
    key: &str,
) -> AppResult<LocalMcpServersState> {
    let (path, path_source) = resolve_config_path(settings)?;
    let normalized_key = key.trim();

    if normalized_key.is_empty() {
        return Err(AppError::Config("Server key cannot be empty".to_string()));
    }

    if !path.exists() {
        return Ok(LocalMcpServersState {
            path: path.to_string_lossy().to_string(),
            path_source,
            exists: false,
            error: None,
            servers: Vec::new(),
            unsupported_entries: Vec::new(),
        });
    }

    let mut document = load_document(&path)?;
    let mut mcp_servers = get_mcp_servers_map(&document.root)?;
    mcp_servers.remove(normalized_key);
    document
        .root
        .insert("mcpServers".to_string(), Value::Object(mcp_servers));

    save_document(&path, &document.root)?;
    state_from_document(load_document(&path)?, &path, path_source, None)
}

fn state_from_document(
    document: ClaudeConfigDocument,
    path: &Path,
    path_source: String,
    error: Option<String>,
) -> AppResult<LocalMcpServersState> {
    let mcp_servers = get_mcp_servers_map(&document.root)?;
    let mut servers = Vec::new();
    let mut unsupported_entries = Vec::new();

    for (key, value) in mcp_servers {
        match parse_entry(&key, &value) {
            Ok(server) => servers.push(server),
            Err(reason) => unsupported_entries.push(UnsupportedLocalMcpEntry { key, reason }),
        }
    }

    servers.sort_by(|left, right| left.key.cmp(&right.key));
    unsupported_entries.sort_by(|left, right| left.key.cmp(&right.key));

    Ok(LocalMcpServersState {
        path: path.to_string_lossy().to_string(),
        path_source,
        exists: document.exists,
        error,
        servers,
        unsupported_entries,
    })
}

fn parse_entry(key: &str, value: &Value) -> Result<LocalMcpServerConfig, String> {
    let object = value
        .as_object()
        .ok_or_else(|| "条目不是 JSON 对象".to_string())?;

    let command = object
        .get("command")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "仅支持包含 command 的本地 stdio server".to_string())?;

    let args = match object.get("args") {
        None => Vec::new(),
        Some(Value::Array(values)) => values
            .iter()
            .map(|value| {
                value
                    .as_str()
                    .map(str::to_string)
                    .ok_or_else(|| "args 必须是字符串数组".to_string())
            })
            .collect::<Result<Vec<_>, _>>()?,
        Some(_) => return Err("args 必须是字符串数组".to_string()),
    };

    let env = match object.get("env") {
        None => HashMap::new(),
        Some(Value::Object(values)) => values
            .iter()
            .map(|(env_key, env_value)| {
                env_value
                    .as_str()
                    .map(|value| (env_key.clone(), value.to_string()))
                    .ok_or_else(|| "env 的值必须是字符串".to_string())
            })
            .collect::<Result<HashMap<_, _>, _>>()?,
        Some(_) => return Err("env 必须是对象".to_string()),
    };

    let cwd = match object.get("cwd") {
        None => None,
        Some(Value::String(value)) if value.trim().is_empty() => None,
        Some(Value::String(value)) => Some(value.clone()),
        Some(_) => return Err("cwd 必须是字符串".to_string()),
    };

    Ok(LocalMcpServerConfig {
        key: key.to_string(),
        command: command.to_string(),
        args,
        env,
        cwd,
    })
}

fn build_entry_value(existing: Option<&Value>, config: &LocalMcpServerConfig) -> AppResult<Value> {
    let mut object = match existing {
        Some(Value::Object(values)) => values.clone(),
        _ => Map::new(),
    };

    object.insert("command".to_string(), Value::String(config.command.clone()));
    object.insert(
        "args".to_string(),
        Value::Array(
            config
                .args
                .iter()
                .map(|value| Value::String(value.clone()))
                .collect(),
        ),
    );

    let env = config
        .env
        .iter()
        .map(|(key, value)| (key.clone(), Value::String(value.clone())))
        .collect::<Map<_, _>>();
    object.insert("env".to_string(), Value::Object(env));

    if let Some(cwd) = config.cwd.as_ref() {
        object.insert("cwd".to_string(), Value::String(cwd.clone()));
    } else {
        object.remove("cwd");
    }

    Ok(Value::Object(object))
}

fn normalize_config(config: LocalMcpServerConfig) -> AppResult<LocalMcpServerConfig> {
    let key = config.key.trim().to_string();
    let command = config.command.trim().to_string();

    if key.is_empty() {
        return Err(AppError::Config("Server key cannot be empty".to_string()));
    }

    if command.is_empty() {
        return Err(AppError::Config("Command cannot be empty".to_string()));
    }

    let args = config
        .args
        .into_iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>();

    let env = config
        .env
        .into_iter()
        .map(|(env_key, env_value)| (env_key.trim().to_string(), env_value))
        .filter(|(env_key, _)| !env_key.is_empty())
        .collect::<HashMap<_, _>>();

    let cwd = config
        .cwd
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    Ok(LocalMcpServerConfig {
        key,
        command,
        args,
        env,
        cwd,
    })
}

fn resolve_config_path(settings: &AppSettings) -> AppResult<(PathBuf, String)> {
    if let Some(path) = settings
        .claude_3p_config_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        return Ok((expand_home(path)?, "override".to_string()));
    }

    default_config_path()
        .map(|path| (path, "default".to_string()))
        .ok_or_else(|| AppError::Config("Could not resolve Claude 3p config path".to_string()))
}

fn default_config_path() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        return dirs::home_dir().map(|home| {
            home.join("Library/Application Support/Claude-3p/claude_desktop_config.json")
        });
    }

    #[cfg(not(target_os = "macos"))]
    {
        dirs::config_dir().map(|dir| dir.join("Claude-3p/claude_desktop_config.json"))
    }
}

fn expand_home(path: &str) -> AppResult<PathBuf> {
    if path == "~" {
        return dirs::home_dir()
            .ok_or_else(|| AppError::Config("Could not resolve home directory".to_string()));
    }

    if let Some(remainder) = path.strip_prefix("~/") {
        return dirs::home_dir()
            .map(|home| home.join(remainder))
            .ok_or_else(|| AppError::Config("Could not resolve home directory".to_string()));
    }

    Ok(PathBuf::from(path))
}

fn load_document(path: &Path) -> AppResult<ClaudeConfigDocument> {
    if !path.exists() {
        return Ok(ClaudeConfigDocument {
            root: default_root(),
            exists: false,
        });
    }

    let content = std::fs::read_to_string(path)?;
    let value: Value = serde_json::from_str(&content).map_err(|error| {
        AppError::Config(format!("Failed to parse Claude 3p config: {}", error))
    })?;
    let root = value.as_object().cloned().ok_or_else(|| {
        AppError::Config("Claude 3p config root must be a JSON object".to_string())
    })?;

    Ok(ClaudeConfigDocument { root, exists: true })
}

fn save_document(path: &Path, root: &Map<String, Value>) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let content = serde_json::to_string_pretty(&Value::Object(root.clone()))?;
    std::fs::write(path, content)?;
    Ok(())
}

fn get_mcp_servers_map(root: &Map<String, Value>) -> AppResult<Map<String, Value>> {
    match root.get("mcpServers") {
        None => Ok(Map::new()),
        Some(Value::Object(values)) => Ok(values.clone()),
        Some(_) => Err(AppError::Config(
            "Claude 3p config field \"mcpServers\" must be a JSON object".to_string(),
        )),
    }
}

fn default_root() -> Map<String, Value> {
    let mut root = Map::new();
    root.insert("mcpServers".to_string(), Value::Object(Map::new()));
    root.insert(
        "deploymentMode".to_string(),
        Value::String("3p".to_string()),
    );
    root.insert("enterpriseConfig".to_string(), Value::Object(Map::new()));
    root.insert("preferences".to_string(), Value::Object(Map::new()));
    root
}
