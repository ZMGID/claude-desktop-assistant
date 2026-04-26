use crate::commands::AppSettings;
use std::{sync::Mutex, time::Instant};

pub struct AppState {
    pub settings: Mutex<AppSettings>,
    pub sidecar_port: Mutex<Option<u16>>,
    pub sidecar_pid: Mutex<Option<u32>>,
    pub light_mode: Mutex<bool>,
    pub tray_refresh_paused_until: Mutex<Option<Instant>>,
    pub tray_refresh_scheduled: Mutex<bool>,
    pub http_client: reqwest::Client,
}
