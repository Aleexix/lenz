//! Rutas y nombres compartidos por la app y el daemon.
//! Las builds de desarrollo usan nombres con `-dev` para no chocar con una versión instalada.

use std::path::PathBuf;

fn app_dir_name() -> &'static str {
    if cfg!(debug_assertions) {
        "Lenz-dev"
    } else {
        "Lenz"
    }
}

/// Variables para aislar un daemon (tests de integración): carpeta de datos y endpoint propios.
pub const DATA_DIR_ENV: &str = "LENZ_DATA_DIR";
pub const ENDPOINT_ENV: &str = "LENZ_ENDPOINT";

/// Carpeta de datos local: `%LOCALAPPDATA%\Lenz` en Windows, `~/Library/Application Support/Lenz` en macOS.
pub fn data_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os(DATA_DIR_ENV) {
        return PathBuf::from(dir);
    }
    dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(app_dir_name())
}

pub fn daemon_log() -> PathBuf {
    data_dir().join("daemon.log")
}

/// Últimos límites del plan de Claude que mandó Claude Code (`lenz-daemon --statusline`).
pub fn claude_limits() -> PathBuf {
    data_dir().join("claude-limits.json")
}

/// Límites del plan de cada cuenta de Claude Code (un archivo por cuenta).
pub fn claude_limits_dir() -> PathBuf {
    data_dir().join("claude-limits")
}

/// Carpetas de datos de las dos builds (instalada y de desarrollo) que existan en este equipo.
/// La línea de estado de Claude Code es una sola para las dos: escribe en ambas.
pub fn all_data_dirs() -> Vec<PathBuf> {
    if std::env::var_os(DATA_DIR_ENV).is_some() {
        return vec![data_dir()];
    }
    let base = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
    let mut dirs: Vec<PathBuf> = ["Lenz", "Lenz-dev"]
        .iter()
        .map(|name| base.join(name))
        .filter(|dir| dir.is_dir())
        .collect();
    if !dirs.contains(&data_dir()) {
        dirs.push(data_dir());
    }
    dirs
}

/// Imagen de fondo del lienzo (el formato se reconoce por su contenido).
pub fn canvas_background() -> PathBuf {
    data_dir().join("canvas-background.img")
}

/// Base de datos SQLite del daemon.
pub fn database() -> PathBuf {
    data_dir().join("lenz.db")
}

/// Dirección del daemon: named pipe en Windows, socket Unix en macOS.
pub fn endpoint() -> String {
    if let Ok(endpoint) = std::env::var(ENDPOINT_ENV) {
        return endpoint;
    }
    #[cfg(windows)]
    {
        let user: String = std::env::var("USERNAME")
            .unwrap_or_default()
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .collect();
        let suffix = if cfg!(debug_assertions) { "-dev" } else { "" };
        format!(r"\\.\pipe\lenz-daemon-{user}{suffix}")
    }
    #[cfg(unix)]
    {
        data_dir()
            .join("daemon.sock")
            .to_string_lossy()
            .into_owned()
    }
}
