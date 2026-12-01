//! Límites del plan de Claude (% de la ventana de 5 horas y semanal, y cuándo se reinician).
//!
//! Ese dato no está en los registros locales: Claude Code (2.1.80 o más nuevo) lo entrega a su
//! **línea de estado**. Con permiso del usuario (botón "Conectar" en la UI), Lenz registra
//! `lenz-daemon --statusline` como `statusLine` en el `settings.json` de cada cuenta de Claude
//! Code (ver `claude_accounts`). Claude Code lo ejecuta con un JSON por stdin y con su propio
//! entorno (`CLAUDE_CONFIG_DIR` dice de qué cuenta es); guardamos los límites de esa cuenta en
//! `paths::claude_limits_dir()` y no imprimimos nada, así Claude Code no muestra ninguna línea
//! en la terminal (el dato solo se ve en Lenz).
//!
//! El comando apunta a una copia fija del daemon (`bin/` en la carpeta de datos), no al binario
//! que corre: en Windows la app lanza copias con nombre por build que se borran (ver
//! [`stable_exe`]). Si el comando registrado quedó viejo, [`repair`] lo corrige al arrancar.
//!
//! Nunca se pisa una línea de estado ajena, y antes de editar se guarda una copia del archivo.

use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::Context;
use lenz_protocol::{paths, AccountLimits, ClaudeLimits, LimitWindow};
use serde_json::{json, Map, Value};

use crate::claude_accounts::{self, Account};

/// Marca para reconocer nuestra línea de estado dentro de la configuración de Claude Code.
const FLAG: &str = "--statusline";

/// Modo `lenz-daemon --statusline`: lo ejecuta Claude Code en cada actualización de su
/// línea de estado. Debe ser rápido y no fallar nunca de forma visible.
pub fn run_statusline() {
    let mut input = String::new();
    let _ = std::io::stdin().read_to_string(&mut input);
    let Ok(v) = serde_json::from_str::<Value>(&input) else {
        return;
    };
    let limits = v.get("rate_limits");
    let five = limits.and_then(|l| window(l.get("five_hour")?));
    let week = limits.and_then(|l| window(l.get("seven_day")?));
    let Some(account) = claude_accounts::current_dir() else {
        return;
    };
    if five.is_some() || week.is_some() {
        let saved = json!({
            "updatedMs": now_ms(),
            "fiveHour": five.as_ref().map(window_json),
            "sevenDay": week.as_ref().map(window_json),
        });
        // La línea de estado es una sola para la app instalada y la de desarrollo: escribe en
        // la carpeta de datos de las dos.
        let file = limits_file_name(&claude_accounts::id_of(&account));
        for dir in paths::all_data_dirs() {
            let path = dir.join("claude-limits").join(&file);
            let _ = write_atomic(&path, saved.to_string().as_bytes());
        }
    }

    // Sin salida: Claude Code no dibuja ninguna línea de estado en la terminal.
}

/// Nombre del archivo de límites de una cuenta: un hash corto de su carpeta (FNV-1a).
fn limits_file_name(id: &str) -> String {
    let hash = id.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
    });
    format!("{hash:016x}.json")
}

/// Estado de una cuenta: si la línea de estado de Lenz está registrada y sus últimos límites.
fn account_status(account: &Account, now: i64) -> AccountLimits {
    let (connected, conflict) = match read_settings_at(&account.settings_path()) {
        Ok(settings) => match settings.get("statusLine") {
            None => (false, false),
            Some(line) => {
                let ours = is_ours(line);
                (ours, !ours)
            }
        },
        Err(_) => (false, false),
    };
    let saved: Option<Value> =
        fs::read_to_string(paths::claude_limits_dir().join(limits_file_name(&account.id)))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok());
    let read = |key: &str| {
        let w = saved.as_ref()?.get(key)?;
        let used_percent = w.get("usedPercent")?.as_f64()?;
        let resets_at_ms = w.get("resetsAtMs").and_then(Value::as_i64);
        // Si ya pasó la hora de reinicio, la ventana volvió a empezar.
        Some(match resets_at_ms {
            Some(at) if at <= now => LimitWindow {
                used_percent: 0.0,
                resets_at_ms: None,
            },
            _ => LimitWindow {
                used_percent,
                resets_at_ms,
            },
        })
    };
    AccountLimits {
        id: account.id.clone(),
        name: account.name.clone(),
        email: account.email(),
        connected,
        conflict,
        updated_ms: saved.as_ref().and_then(|s| s.get("updatedMs")?.as_i64()),
        five_hour: read("fiveHour"),
        seven_day: read("sevenDay"),
    }
}

/// Estado actual de todas las cuentas. Los campos sueltos son los de la primera.
pub fn status() -> ClaudeLimits {
    let now = now_ms();
    let accounts: Vec<AccountLimits> = claude_accounts::discover()
        .iter()
        .map(|a| account_status(a, now))
        .collect();
    let first = accounts.first();
    ClaudeLimits {
        connected: first.is_some_and(|a| a.connected),
        conflict: first.is_some_and(|a| a.conflict),
        updated_ms: first.and_then(|a| a.updated_ms),
        five_hour: first.and_then(|a| a.five_hour.clone()),
        seven_day: first.and_then(|a| a.seven_day.clone()),
        accounts,
    }
}

/// Registra o quita la línea de estado de Lenz en todas las cuentas. No toca una línea de
/// estado ajena: esa cuenta queda sin conectar (y la UI lo dice).
pub fn set_enabled(enabled: bool) -> anyhow::Result<ClaudeLimits> {
    let accounts = claude_accounts::discover();
    anyhow::ensure!(
        !accounts.is_empty(),
        "no se encontró la carpeta de Claude Code"
    );
    let command = if enabled {
        Some(statusline_command()?)
    } else {
        None
    };
    let mut changed = 0;
    let mut conflicts = 0;
    for account in &accounts {
        match write_statusline(account, command.as_deref()) {
            Ok(true) => changed += 1,
            Ok(false) => {}
            Err(e) if e.is::<Conflict>() => conflicts += 1,
            Err(e) => return Err(e),
        }
    }
    if enabled && changed == 0 && conflicts == accounts.len() {
        anyhow::bail!("ya hay otra línea de estado en Claude Code; Lenz no la reemplaza");
    }
    Ok(status())
}

#[derive(Debug)]
struct Conflict;

impl std::fmt::Display for Conflict {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("otra línea de estado")
    }
}

impl std::error::Error for Conflict {}

/// Pone (`Some`) o quita (`None`) nuestra línea de estado en una cuenta. `Ok(true)` si escribió.
fn write_statusline(account: &Account, command: Option<&str>) -> anyhow::Result<bool> {
    let path = account.settings_path();
    let mut settings = read_settings_at(&path).unwrap_or_else(|_| Value::Object(Map::new()));
    let obj = settings
        .as_object_mut()
        .with_context(|| format!("{} no es un objeto JSON", path.display()))?;
    let current = obj.get("statusLine");
    match (command, current) {
        (_, Some(line)) if !is_ours(line) => {
            return if command.is_some() {
                Err(Conflict.into())
            } else {
                Ok(false)
            }
        }
        (None, None) => return Ok(false),
        (Some(cmd), Some(line)) if line.get("command").and_then(Value::as_str) == Some(cmd) => {
            return Ok(false)
        }
        _ => {}
    }
    match command {
        Some(cmd) => {
            obj.insert(
                "statusLine".into(),
                json!({ "type": "command", "command": cmd, "padding": 0 }),
            );
        }
        None => {
            obj.remove("statusLine");
        }
    }
    save_settings(&path, &settings)?;
    tracing::info!(enabled = command.is_some(), path = %path.display(), "línea de estado de Claude Code actualizada");
    Ok(true)
}

/// Al arrancar: si alguna cuenta tiene nuestra línea de estado apuntando a otro binario (una
/// copia que ya no existe, o la de la otra build), la apunta a la copia fija de este daemon.
pub fn repair() {
    let accounts = claude_accounts::discover();
    let connected: Vec<&Account> = accounts
        .iter()
        .filter(|a| {
            read_settings_at(&a.settings_path())
                .ok()
                .and_then(|s| s.get("statusLine").cloned())
                .is_some_and(|line| is_ours(&line))
        })
        .collect();
    if connected.is_empty() {
        return;
    }
    let command = match statusline_command() {
        Ok(c) => c,
        Err(e) => {
            tracing::warn!(error = %e, "no se pudo preparar la línea de estado");
            return;
        }
    };
    for account in connected {
        if let Err(e) = write_statusline(account, Some(&command)) {
            tracing::warn!(error = %format!("{e:#}"), "no se pudo actualizar la línea de estado");
        }
    }
}

fn is_ours(line: &Value) -> bool {
    line.get("command")
        .and_then(Value::as_str)
        .is_some_and(|c| c.contains("lenz-daemon") && c.contains(FLAG))
}

/// Comando con la ruta de la copia fija del daemon. Barras `/` también en Windows: Claude Code
/// corre los comandos con bash, y así la ruta sirve igual.
fn statusline_command() -> anyhow::Result<String> {
    let exe = stable_exe()?;
    let exe = exe.to_string_lossy().replace('\\', "/");
    Ok(format!("\"{exe}\" {FLAG}"))
}

/// Un binario del daemon cuya ruta no cambia, para registrarlo en Claude Code (línea de estado
/// y hooks). En Windows la app corre una copia con nombre por build que se borra al actualizar:
/// se copia a `<datos>/bin/lenz-daemon.exe` (solo si cambió). En macOS el daemon corre desde el
/// bundle, cuya ruta ya es fija.
pub fn stable_exe() -> anyhow::Result<PathBuf> {
    let exe = std::env::current_exe()?;
    if !cfg!(windows) {
        return Ok(exe);
    }
    let target = paths::data_dir().join("bin").join("lenz-daemon.exe");
    let same = |a: &Path, b: &Path| {
        let (Ok(a), Ok(b)) = (fs::metadata(a), fs::metadata(b)) else {
            return false;
        };
        a.len() == b.len() && a.modified().ok() <= b.modified().ok()
    };
    if !same(&exe, &target) {
        fs::create_dir_all(target.parent().context("ruta sin carpeta")?)?;
        let tmp = target.with_extension("exe.lenz-tmp");
        fs::copy(&exe, &tmp).context("no se pudo copiar el daemon")?;
        // Si Claude Code lo está ejecutando justo ahora, queda el anterior hasta la próxima vez.
        if fs::rename(&tmp, &target).is_err() {
            let _ = fs::remove_file(&tmp);
            if !target.exists() {
                anyhow::bail!(
                    "no se pudo dejar la copia del daemon en {}",
                    target.display()
                );
            }
        }
    }
    Ok(target)
}

pub(crate) fn read_settings_at(path: &Path) -> anyhow::Result<Value> {
    if !path.exists() {
        return Ok(Value::Object(Map::new()));
    }
    let text = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&text)?)
}

/// Guarda un `settings.json` de Claude Code, con copia de respaldo del anterior.
pub(crate) fn save_settings(path: &Path, settings: &Value) -> anyhow::Result<()> {
    if path.exists() {
        let backup = path.with_extension("json.lenz-backup");
        fs::copy(path, &backup)
            .with_context(|| format!("no se pudo respaldar {}", path.display()))?;
    }
    let text = serde_json::to_string_pretty(settings)? + "\n";
    write_atomic(path, text.as_bytes())?;
    Ok(())
}

/// Una ventana de `rate_limits`. `resets_at` llega en segundos (o como fecha ISO).
fn window(v: &Value) -> Option<LimitWindow> {
    let used_percent = v
        .get("used_percentage")
        .or_else(|| v.get("utilization"))?
        .as_f64()?;
    let resets_at_ms = match v.get("resets_at") {
        Some(Value::Number(n)) => n.as_f64().map(|s| (s * 1000.0) as i64),
        Some(Value::String(s)) => crate::usage::parse_rfc3339_ms(s),
        _ => None,
    };
    Some(LimitWindow {
        used_percent,
        resets_at_ms,
    })
}

fn window_json(w: &LimitWindow) -> Value {
    json!({ "usedPercent": w.used_percent, "resetsAtMs": w.resets_at_ms })
}

/// Escribe en un archivo temporal y lo renombra: nunca queda un archivo a medias.
pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("lenz-tmp");
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, path)
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_rate_limit_windows() {
        let w = window(&json!({ "used_percentage": 42.5, "resets_at": 1_794_668_573 })).unwrap();
        assert_eq!(w.used_percent, 42.5);
        assert_eq!(w.resets_at_ms, Some(1_794_668_573_000));
        let iso = window(&json!({ "utilization": 10, "resets_at": "2026-11-14T15:02:53Z" }));
        assert_eq!(iso.unwrap().resets_at_ms, Some(1_794_668_573_000));
        assert!(window(&json!({ "resets_at": 1 })).is_none());
    }

    #[test]
    fn recognizes_its_own_statusline() {
        let ours = json!({ "command": "\"C:/x/lenz-daemon.exe\" --statusline" });
        let other = json!({ "command": "ccstatusline" });
        assert!(is_ours(&ours));
        assert!(!is_ours(&other));
    }
}
