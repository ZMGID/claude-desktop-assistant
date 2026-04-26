use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error, Serialize)]
#[serde(tag = "type", content = "message")]
pub enum AppError {
    #[error("IO error: {0}")]
    Io(String),
    #[error("Certificate error: {0}")]
    Cert(String),
    #[error("Config error: {0}")]
    Config(String),
    #[error("Proxy error: {0}")]
    Proxy(String),
    #[error("MobileConfig error: {0}")]
    MobileConfig(String),
    #[error("Shell error: {0}")]
    Shell(String),
}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::Io(e.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        AppError::Config(e.to_string())
    }
}

impl From<rcgen::Error> for AppError {
    fn from(e: rcgen::Error) -> Self {
        AppError::Cert(e.to_string())
    }
}

impl From<plist::Error> for AppError {
    fn from(e: plist::Error) -> Self {
        AppError::MobileConfig(e.to_string())
    }
}

impl From<reqwest::Error> for AppError {
    fn from(e: reqwest::Error) -> Self {
        AppError::Proxy(e.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
