// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "macos")]
    bootstrap_macos_alias();

    mcp_proxy_manager_lib::run();
}

#[cfg(target_os = "macos")]
fn bootstrap_macos_alias() {
    use std::ffi::OsStr;
    use std::os::unix::{fs::symlink, process::CommandExt};
    use std::process::Command;

    const ALIAS_NAME: &str = "Claude Desktop Assistant";
    const ALIAS_ENV: &str = "CLAUDE_DESKTOP_ASSISTANT_ALIAS_BOOTSTRAPPED";

    if std::env::var_os(ALIAS_ENV).is_some() {
        return;
    }

    let current_exe = match std::env::current_exe() {
        Ok(path) => path,
        Err(_) => return,
    };

    if is_bundled_app_executable(&current_exe)
        || current_exe.file_name() == Some(OsStr::new(ALIAS_NAME))
    {
        return;
    }

    let alias_path = current_exe.with_file_name(ALIAS_NAME);
    if let Ok(metadata) = std::fs::symlink_metadata(&alias_path) {
        if metadata.file_type().is_symlink() || metadata.is_file() {
            let _ = std::fs::remove_file(&alias_path);
        } else {
            return;
        }
    }

    if symlink(&current_exe, &alias_path).is_err() {
        return;
    }

    let mut command = Command::new(&alias_path);
    command.args(std::env::args_os().skip(1));
    command.env(ALIAS_ENV, "1");

    let err = command.exec();
    eprintln!("Failed to relaunch via macOS alias: {}", err);
}

#[cfg(target_os = "macos")]
fn is_bundled_app_executable(path: &std::path::Path) -> bool {
    use std::ffi::OsStr;
    use std::path::Path;

    path.parent().and_then(Path::file_name) == Some(OsStr::new("MacOS"))
        && path
            .parent()
            .and_then(Path::parent)
            .and_then(Path::file_name)
            == Some(OsStr::new("Contents"))
}
