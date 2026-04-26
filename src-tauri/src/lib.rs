pub mod cert;
pub mod commands;
pub mod error;
pub mod local_mcp;
pub mod mobileconfig;
pub mod skills;
pub mod state;

use serde::Deserialize;
use std::time::{Duration, Instant};
use tauri::{menu::MenuBuilder, ActivationPolicy, Manager};

const TRAY_ID: &str = "menu-bar";
const APP_ICON_PNG: &[u8] = include_bytes!("../icons/128x128@2x.png");
const TRAY_TEMPLATE_RGBA: &[u8] = include_bytes!("../icons/tray-template.rgba");
const TRAY_MENU_INTERACTION_COOLDOWN: Duration = Duration::from_millis(1200);
#[cfg(target_os = "macos")]
const MACOS_PROCESS_NAME: &[u8] = b"Claude Desktop Assistant\0";

#[derive(Debug, Clone, Deserialize)]
struct TrayServerStatus {
    id: String,
    name: String,
    running: bool,
}

#[derive(Debug, Deserialize)]
struct TrayStatusResponse {
    servers: Vec<TrayServerStatus>,
}

pub fn run() {
    #[cfg(target_os = "macos")]
    let _ = apply_macos_process_name();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let settings = commands::load_settings()?;
            let http_client = create_localhost_http_client();

            app.manage(state::AppState {
                settings: std::sync::Mutex::new(settings.clone()),
                sidecar_port: std::sync::Mutex::new(None),
                sidecar_pid: std::sync::Mutex::new(None),
                light_mode: std::sync::Mutex::new(false),
                tray_refresh_paused_until: std::sync::Mutex::new(None),
                tray_refresh_scheduled: std::sync::Mutex::new(false),
                http_client,
            });

            let _ = apply_window_icon(&app.handle());
            #[cfg(target_os = "macos")]
            {
                let _ = apply_macos_app_icon();
                let _ = apply_macos_process_name();
            }

            let menu = build_tray_menu(&app.handle(), &[])?;
            let tray_icon = menu_bar_icon();
            let tray = tauri::tray::TrayIconBuilder::with_id(TRAY_ID)
                .icon(tray_icon)
                .menu(&menu)
                .on_tray_icon_event(|tray, event| {
                    if let tauri::tray::TrayIconEvent::Click { .. } = event {
                        pause_tray_refresh(tray.app_handle(), TRAY_MENU_INTERACTION_COOLDOWN);
                    }
                })
                .on_menu_event(|app_handle, event| match event.id().as_ref() {
                    "show" => {
                        let _ = toggle_main_window(&app_handle);
                        schedule_tray_menu_refresh(
                            app_handle.clone(),
                            TRAY_MENU_INTERACTION_COOLDOWN,
                        );
                    }
                    "light-toggle" => {
                        let enabled = !is_light_mode(&app_handle);
                        let _ = set_light_mode_enabled(&app_handle, enabled);
                    }
                    "quit" => {
                        app_handle.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            #[cfg(target_os = "macos")]
            let _ = tray.set_icon_as_template(true);

            // Spawn Node.js sidecar and auto-start enabled servers
            let app_handle = app.handle().clone();
            let enabled_servers: Vec<String> = settings
                .servers
                .iter()
                .filter(|s| s.enabled)
                .map(|s| s.id.clone())
                .collect();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = spawn_sidecar(app_handle.clone()).await {
                    eprintln!("Failed to spawn sidecar: {}", e);
                    refresh_tray_menu(app_handle);
                    return;
                }

                // Auto-start enabled servers after sidecar is ready
                for id in enabled_servers {
                    let state = app_handle.state::<state::AppState>();
                    if let Err(e) = commands::start_server(state, app_handle.clone(), id).await {
                        eprintln!("Auto-start server failed: {}", e);
                    }
                }

                refresh_tray_menu(app_handle);
            });

            let refresh_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                    refresh_tray_menu(refresh_handle.clone());
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_servers,
            commands::add_server,
            commands::update_server,
            commands::remove_server,
            commands::get_settings,
            commands::update_settings,
            commands::generate_certificates,
            commands::trust_certificate,
            commands::generate_mobileconfig_cmd,
            commands::start_server,
            commands::stop_server,
            commands::get_proxy_status,
            commands::get_tool_stats,
            commands::reset_tool_stats,
            commands::get_local_mcp_servers,
            commands::upsert_local_mcp_server,
            commands::remove_local_mcp_server,
            commands::get_skills_overview,
            commands::get_skill_detail,
            commands::upsert_personal_skill,
            commands::remove_personal_skill,
            commands::get_light_mode,
            commands::set_light_mode,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| match event {
        tauri::RunEvent::WindowEvent {
            label,
            event: window_event,
            ..
        } => {
            if label == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = window_event {
                    api.prevent_close();
                    let _ = hide_main_window(app_handle);
                    schedule_tray_menu_refresh(app_handle.clone(), Duration::from_millis(150));
                }
            }
        }
        tauri::RunEvent::ExitRequested { .. } => {
            cleanup_sidecar(app_handle);
        }
        _ => {}
    });
}

fn build_tray_menu(
    app: &tauri::AppHandle,
    running_servers: &[TrayServerStatus],
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let mut builder = MenuBuilder::new(app);

    if !running_servers.is_empty() {
        let running_header = tauri::menu::MenuItem::with_id(
            app,
            "running-header",
            "运行中 MCP",
            false,
            None::<&str>,
        )?;
        builder = builder.item(&running_header);

        for server in running_servers {
            builder = builder.icon(
                format!("status:{}", server.id),
                &server.name,
                running_status_icon(),
            );
        }

        builder = builder.separator();
    }

    let show_text = if main_window_visible(app) {
        "隐藏窗口"
    } else {
        "显示窗口"
    };
    let light_text = if is_light_mode(app) {
        "退出轻量模式"
    } else {
        "进入轻量模式"
    };

    builder
        .text("show", show_text)
        .text("light-toggle", light_text)
        .separator()
        .text("quit", "退出")
        .build()
}

fn main_window_visible(app: &tauri::AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false)
}

fn is_light_mode(app: &tauri::AppHandle) -> bool {
    app.state::<state::AppState>()
        .light_mode
        .lock()
        .map(|guard| *guard)
        .unwrap_or(false)
}

fn hide_main_window(app: &tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn show_main_window(app: &tauri::AppHandle) -> Result<(), String> {
    let _ = apply_window_icon(app);
    #[cfg(target_os = "macos")]
    {
        let _ = apply_macos_app_icon();
        let _ = apply_macos_process_name();
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn toggle_main_window(app: &tauri::AppHandle) -> Result<(), String> {
    if main_window_visible(app) {
        hide_main_window(app)
    } else {
        show_main_window(app)
    }
}

pub(crate) fn apply_light_mode(app: &tauri::AppHandle, enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        if enabled {
            app.set_activation_policy(ActivationPolicy::Accessory)
                .map_err(|e| e.to_string())?;
            app.set_dock_visibility(false).map_err(|e| e.to_string())?;
            hide_main_window(app)?;
        } else {
            app.set_activation_policy(ActivationPolicy::Regular)
                .map_err(|e| e.to_string())?;
            app.set_dock_visibility(true).map_err(|e| e.to_string())?;
            show_main_window(app)?;
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        if enabled {
            hide_main_window(app)?;
        } else {
            show_main_window(app)?;
        }
    }

    Ok(())
}

pub(crate) fn set_light_mode_enabled(app: &tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let previous = is_light_mode(app);
    {
        let state = app.state::<state::AppState>();
        let mut guard = state
            .light_mode
            .lock()
            .map_err(|_| "Lock poisoned".to_string())?;
        *guard = enabled;
    }

    if let Err(e) = apply_light_mode(app, enabled) {
        let state = app.state::<state::AppState>();
        if let Ok(mut guard) = state.light_mode.lock() {
            *guard = previous;
        }
        return Err(e);
    }

    schedule_tray_menu_refresh(app.clone(), Duration::from_millis(150));
    Ok(())
}

pub(crate) fn refresh_tray_menu(app: tauri::AppHandle) {
    if let Some(delay) = tray_refresh_delay(&app) {
        schedule_tray_menu_refresh(app, delay);
        return;
    }

    tauri::async_runtime::spawn(async move {
        let running_servers = fetch_running_servers(&app).await.unwrap_or_default();
        if let Err(e) = apply_tray_menu(&app, &running_servers) {
            eprintln!("Failed to refresh tray menu: {}", e);
        }
    });
}

fn pause_tray_refresh(app: &tauri::AppHandle, duration: Duration) {
    let state = app.state::<state::AppState>();
    if let Ok(mut guard) = state.tray_refresh_paused_until.lock() {
        *guard = Some(Instant::now() + duration);
    };
}

fn tray_refresh_delay(app: &tauri::AppHandle) -> Option<Duration> {
    let state = app.state::<state::AppState>();
    let mut guard = state.tray_refresh_paused_until.lock().ok()?;
    match *guard {
        Some(until) if until > Instant::now() => Some(until.duration_since(Instant::now())),
        Some(_) => {
            *guard = None;
            None
        }
        None => None,
    }
}

fn schedule_tray_menu_refresh(app: tauri::AppHandle, delay: Duration) {
    let should_schedule = {
        let state = app.state::<state::AppState>();
        let should_schedule = match state.tray_refresh_scheduled.lock() {
            Ok(mut guard) => {
                if *guard {
                    false
                } else {
                    *guard = true;
                    true
                }
            }
            Err(_) => true,
        };
        should_schedule
    };

    if !should_schedule {
        return;
    }

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(delay).await;
        if let Ok(mut guard) = app.state::<state::AppState>().tray_refresh_scheduled.lock() {
            *guard = false;
        }
        refresh_tray_menu(app);
    });
}

async fn fetch_running_servers(app: &tauri::AppHandle) -> Result<Vec<TrayServerStatus>, String> {
    let state = app.state::<state::AppState>();
    let port = state
        .sidecar_port
        .lock()
        .map_err(|_| "Lock poisoned".to_string())?
        .ok_or_else(|| "Sidecar not running".to_string())?;
    let client = state.http_client.clone();

    let response = client
        .get(format!("http://127.0.0.1:{}/api/status", port))
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !response.status().is_success() {
        return Ok(Vec::new());
    }

    let status: TrayStatusResponse = response.json().await.map_err(|e| e.to_string())?;
    Ok(status
        .servers
        .into_iter()
        .filter(|server| server.running)
        .collect())
}

fn apply_tray_menu(
    app: &tauri::AppHandle,
    running_servers: &[TrayServerStatus],
) -> Result<(), String> {
    let tray = app
        .tray_by_id(TRAY_ID)
        .ok_or_else(|| "Tray icon not available".to_string())?;
    let menu = build_tray_menu(app, running_servers).map_err(|e| e.to_string())?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())
}

fn cleanup_sidecar(app: &tauri::AppHandle) {
    let state = app.state::<state::AppState>();
    let port = state.sidecar_port.lock().ok().and_then(|g| *g);
    let pid = state.sidecar_pid.lock().ok().and_then(|g| *g);

    println!("[cleanup] Stopping sidecar...");

    // 1. Try graceful shutdown via HTTP
    if let Some(port) = port {
        let client = create_localhost_http_client();
        let url = format!("http://127.0.0.1:{}/shutdown", port);
        let _ = tauri::async_runtime::block_on(async {
            let _ = client
                .post(&url)
                .timeout(std::time::Duration::from_secs(2))
                .send()
                .await;
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        });
    }

    // 2. Force kill if still alive
    if let Some(pid) = pid {
        if let Some(port) = port {
            let addr = format!("127.0.0.1:{}", port);
            let still_alive = std::net::TcpStream::connect(&addr).is_ok();
            if still_alive {
                println!("[cleanup] Sidecar still alive, killing PID {}", pid);
                let _ = std::process::Command::new("kill")
                    .args(["-9", &pid.to_string()])
                    .output();
            }
        }
    }

    remove_saved_sidecar_port();
}

fn get_sidecar_port_file() -> std::path::PathBuf {
    get_app_config_dir().join("sidecar-port.json")
}

fn get_tool_stats_file() -> std::path::PathBuf {
    get_app_config_dir().join("tool-stats.json")
}

fn create_localhost_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .no_proxy()
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

fn get_app_config_dir() -> std::path::PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("mcp-proxy-manager")
}

fn read_saved_sidecar_port() -> Option<u16> {
    let path = get_sidecar_port_file();
    let content = std::fs::read_to_string(path).ok()?;
    let port: u16 = content.parse().ok()?;
    Some(port)
}

fn write_saved_sidecar_port(port: u16) {
    let path = get_sidecar_port_file();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(path, port.to_string());
}

fn remove_saved_sidecar_port() {
    let _ = std::fs::remove_file(get_sidecar_port_file());
}

async fn is_sidecar_alive(port: u16) -> bool {
    let client = create_localhost_http_client();
    let url = format!("http://127.0.0.1:{}/health", port);

    match client
        .get(&url)
        .timeout(std::time::Duration::from_secs(2))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => match resp.json::<serde_json::Value>().await {
            Ok(body) => body
                .get("status")
                .and_then(|value| value.as_str())
                .map(|status| status == "ok")
                .unwrap_or(false),
            Err(_) => false,
        },
        _ => false,
    }
}

async fn spawn_sidecar(app: tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    // Try to reuse existing sidecar
    if let Some(saved_port) = read_saved_sidecar_port() {
        if is_sidecar_alive(saved_port).await {
            println!("[sidecar] Reusing existing sidecar on port {}", saved_port);
            let state = app.state::<state::AppState>();
            let mut port_guard = state.sidecar_port.lock().map_err(|_| "Lock poisoned")?;
            *port_guard = Some(saved_port);
            return Ok(());
        }

        remove_saved_sidecar_port();
    }

    let sidecar_port = find_free_port().await?;

    let sidecar_script = find_sidecar_script(&app).ok_or(
        "Could not find the sidecar entrypoint. Build the bundled sidecar resources or run the app from the project workspace.",
    )?;

    let sidecar_script_str = sidecar_script.to_string_lossy().to_string();
    let tool_stats_path = get_tool_stats_file().to_string_lossy().to_string();

    let mut child = std::process::Command::new("node")
        .args([&sidecar_script_str, &format!("{}", sidecar_port)])
        .env("MCP_PROXY_MANAGER_TOOL_STATS_PATH", &tool_stats_path)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to spawn sidecar with system Node.js: {}. Please install Node.js and try again.", e))?;

    // Wait for sidecar to be ready by polling the health endpoint
    let client = create_localhost_http_client();
    let url = format!("http://127.0.0.1:{}/health", sidecar_port);
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);

    while std::time::Instant::now() < deadline {
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;

        if let Some(status) = child.try_wait()? {
            remove_saved_sidecar_port();
            return Err(
                format!("Sidecar exited before becoming ready (status: {})", status).into(),
            );
        }

        if let Ok(resp) = client
            .get(&url)
            .timeout(std::time::Duration::from_secs(1))
            .send()
            .await
        {
            if resp.status().is_success() {
                let pid = child.id();
                {
                    let state = app.state::<state::AppState>();
                    let mut port_guard = state.sidecar_port.lock().map_err(|_| "Lock poisoned")?;
                    *port_guard = Some(sidecar_port);
                    let mut pid_guard = state.sidecar_pid.lock().map_err(|_| "Lock poisoned")?;
                    *pid_guard = Some(pid);
                }
                write_saved_sidecar_port(sidecar_port);

                // Keep the process handle alive until app exit and rely on explicit cleanup.
                let _ = Box::leak(Box::new(child));
                println!("[sidecar] Sidecar ready on port {}", sidecar_port);
                return Ok(());
            }
        }
    }

    let _ = child.kill();
    let _ = child.wait();
    remove_saved_sidecar_port();
    Err("Sidecar did not become ready within 20 seconds".into())
}

fn find_sidecar_script(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    let candidates = [
        app.path()
            .resource_dir()
            .ok()
            .map(|p| p.join("sidecar/server/dist/index.js")),
        // From current_exe (e.g., target/debug/mcp-proxy-manager) → go up 3 levels to project root
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.to_path_buf()))
            .and_then(|p| p.parent().map(|p| p.to_path_buf()))
            .and_then(|p| p.parent().map(|p| p.join("server/dist/index.js"))),
        // From current_dir → project root
        std::env::current_dir()
            .ok()
            .map(|p| p.join("server/dist/index.js")),
        // From current_dir → src-tauri parent (project root)
        std::env::current_dir()
            .ok()
            .and_then(|p| p.parent().map(|p| p.join("server/dist/index.js"))),
    ];

    for candidate in candidates.into_iter().flatten() {
        if candidate.exists() {
            return Some(candidate);
        }
    }
    None
}

async fn find_free_port() -> Result<u16, Box<dyn std::error::Error>> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    drop(listener);
    Ok(port)
}

fn menu_bar_icon() -> tauri::image::Image<'static> {
    tauri::image::Image::new(TRAY_TEMPLATE_RGBA, 72, 72).to_owned()
}

fn running_status_icon() -> tauri::image::Image<'static> {
    dot_icon(16, 5.0, [52, 199, 89, 255])
}

fn dot_icon(point_size: u32, diameter_points: f32, color: [u8; 4]) -> tauri::image::Image<'static> {
    const BACKING_SCALE: u32 = 2;
    const SAMPLE_OFFSETS: [f32; 2] = [0.25, 0.75];

    let pixel_size = point_size * BACKING_SCALE;
    let diameter_pixels = diameter_points * BACKING_SCALE as f32;
    let radius = diameter_pixels / 2.0;
    let center = pixel_size as f32 / 2.0;
    let mut rgba = vec![0u8; (pixel_size * pixel_size * 4) as usize];

    for y in 0..pixel_size {
        for x in 0..pixel_size {
            let mut covered_samples = 0u8;
            for offset_y in SAMPLE_OFFSETS {
                for offset_x in SAMPLE_OFFSETS {
                    let dx = x as f32 + offset_x - center;
                    let dy = y as f32 + offset_y - center;
                    if dx * dx + dy * dy <= radius * radius {
                        covered_samples += 1;
                    }
                }
            }

            let idx = ((y * pixel_size + x) * 4) as usize;
            rgba[idx] = color[0];
            rgba[idx + 1] = color[1];
            rgba[idx + 2] = color[2];
            rgba[idx + 3] = ((covered_samples as f32 / 4.0) * color[3] as f32).round() as u8;
        }
    }

    tauri::image::Image::new_owned(rgba, pixel_size, pixel_size)
}

fn apply_window_icon(app: &tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        let icon = app
            .default_window_icon()
            .cloned()
            .ok_or_else(|| "Default window icon not available".to_string())?;
        window.set_icon(icon).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn apply_macos_app_icon() -> Result<(), String> {
    use objc2::{AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    let mtm = unsafe { MainThreadMarker::new_unchecked() };
    let app = NSApplication::sharedApplication(mtm);
    let data = NSData::with_bytes(APP_ICON_PNG);
    let app_icon = NSImage::initWithData(NSImage::alloc(), &data)
        .ok_or_else(|| "Failed to create app icon".to_string())?;
    unsafe { app.setApplicationIconImage(Some(&app_icon)) };
    Ok(())
}

#[cfg(target_os = "macos")]
fn apply_macos_process_name() -> Result<(), String> {
    use objc2_foundation::{NSProcessInfo, NSString};

    unsafe extern "C" {
        fn setprogname(progname: *const std::ffi::c_char);
    }

    unsafe {
        setprogname(MACOS_PROCESS_NAME.as_ptr().cast());
    }

    let process_info = NSProcessInfo::processInfo();
    let process_name = NSString::from_str("Claude Desktop Assistant");
    process_info.setProcessName(&process_name);
    Ok(())
}
