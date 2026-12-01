//! Cuentas de Claude Code del equipo. Cada cuenta es una carpeta de configuración: `~/.claude`
//! (la de siempre) y las que se usan con `CLAUDE_CONFIG_DIR`, como `~/.claude-trabajo`. Cada una
//! tiene sus conversaciones (`projects/`), su `settings.json` (hooks y línea de estado) y su plan.

use std::path::{Path, PathBuf};

use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Account {
    /// La carpeta normalizada (ver [`id_of`]).
    pub id: String,
    /// Lo que sigue a `.claude-` en el nombre de la carpeta; `None` en `~/.claude`.
    pub name: Option<String>,
    pub dir: PathBuf,
}

impl Account {
    pub fn settings_path(&self) -> PathBuf {
        self.dir.join("settings.json")
    }

    pub fn projects_dir(&self) -> PathBuf {
        self.dir.join("projects")
    }

    /// Correo de la cuenta, del `.claude.json` que guarda Claude Code. El de `~/.claude` vive en
    /// `~/.claude.json`; el de otra carpeta, adentro de ella.
    pub fn email(&self) -> Option<String> {
        let file = if self.name.is_none() && is_default(&self.dir) {
            dirs::home_dir()?.join(".claude.json")
        } else {
            self.dir.join(".claude.json")
        };
        let text = std::fs::read_to_string(file).ok()?;
        let v: Value = serde_json::from_str(&text).ok()?;
        v.get("oauthAccount")?
            .get("emailAddress")?
            .as_str()
            .map(str::to_string)
    }
}

/// Identificador estable de una carpeta: barras `/`, sin barra final y, en Windows, en minúsculas.
pub fn id_of(dir: &Path) -> String {
    let id = dir
        .to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_string();
    if cfg!(windows) {
        id.to_lowercase()
    } else {
        id
    }
}

fn default_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|h| h.join(".claude"))
}

fn is_default(dir: &Path) -> bool {
    default_dir().is_some_and(|d| id_of(&d) == id_of(dir))
}

/// La carpeta de la cuenta con la que corre este proceso (`CLAUDE_CONFIG_DIR` o `~/.claude`).
/// La usa la línea de estado: Claude Code la ejecuta con su propio entorno.
pub fn current_dir() -> Option<PathBuf> {
    std::env::var_os("CLAUDE_CONFIG_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(default_dir)
}

/// ¿Parece una carpeta de configuración de Claude Code (y no otra cosa que empiece igual)?
fn looks_like_config(dir: &Path) -> bool {
    [
        ".credentials.json",
        ".claude.json",
        "projects",
        "settings.json",
    ]
    .iter()
    .any(|name| dir.join(name).exists())
}

/// `.claude-trabajo` → `trabajo`; `.claude` → `None`. Carpetas con otro nombre (por
/// `CLAUDE_CONFIG_DIR`) usan su nombre tal cual.
fn name_of(dir: &Path) -> Option<String> {
    if is_default(dir) {
        return None;
    }
    let file = dir.file_name()?.to_string_lossy().into_owned();
    let name = file
        .strip_prefix(".claude")
        .map(|rest| rest.trim_start_matches(['-', '_', '.']))
        .filter(|rest| !rest.is_empty())
        .unwrap_or(&file);
    Some(name.to_string())
}

/// Las cuentas del equipo: `~/.claude`, cada `~/.claude-*` que sea una configuración de Claude
/// Code, y la de `CLAUDE_CONFIG_DIR` si el daemon la heredó. Primero la de siempre.
///
/// Un daemon aislado (`LENZ_DATA_DIR`, los tests de integración) usa solo `CLAUDE_CONFIG_DIR`,
/// aunque no exista todavía: nunca toca las cuentas reales del usuario.
pub fn discover() -> Vec<Account> {
    if std::env::var_os(lenz_protocol::paths::DATA_DIR_ENV).is_some() {
        return std::env::var_os("CLAUDE_CONFIG_DIR")
            .filter(|v| !v.is_empty())
            .map(|dir| {
                let dir = PathBuf::from(dir);
                Account {
                    id: id_of(&dir),
                    name: name_of(&dir),
                    dir,
                }
            })
            .into_iter()
            .collect();
    }
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(home) = dirs::home_dir() {
        let default = home.join(".claude");
        if default.is_dir() {
            dirs.push(default);
        }
        let mut others: Vec<PathBuf> = std::fs::read_dir(&home)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                name.starts_with(".claude") && name != ".claude"
            })
            .map(|e| e.path())
            .filter(|p| p.is_dir() && looks_like_config(p))
            .collect();
        others.sort();
        dirs.extend(others);
    }
    if let Some(dir) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|v| !v.is_empty()) {
        let dir = PathBuf::from(dir);
        if dir.is_dir() {
            dirs.push(dir);
        }
    }
    let mut accounts: Vec<Account> = Vec::new();
    for dir in dirs {
        let id = id_of(&dir);
        if accounts.iter().any(|a| a.id == id) {
            continue;
        }
        accounts.push(Account {
            id,
            name: name_of(&dir),
            dir,
        });
    }
    accounts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normaliza_la_carpeta() {
        let id = id_of(Path::new(r"C:\Users\Ana\.claude-trabajo\"));
        if cfg!(windows) {
            assert_eq!(id, "c:/users/ana/.claude-trabajo");
        } else {
            assert_eq!(id, r"C:/Users/Ana/.claude-trabajo");
        }
    }

    #[test]
    fn nombra_la_cuenta_por_su_carpeta() {
        assert_eq!(
            name_of(Path::new("/x/.claude-trabajo")).as_deref(),
            Some("trabajo")
        );
        assert_eq!(
            name_of(Path::new("/x/.claude_personal")).as_deref(),
            Some("personal")
        );
        assert_eq!(name_of(Path::new("/x/otra")).as_deref(), Some("otra"));
    }
}
