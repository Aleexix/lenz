//! Límites del plan de Claude (% de la ventana de 5 horas y semanal, y cuándo se reinician).
//!
//! Ese dato no está en los registros locales: Claude Code (2.1.80 o más nuevo) lo entrega a su
//! **línea de estado**. Con permiso del usuario (botón "Conectar" en la UI), Lenz registra
//! `lenz-daemon --statusline` como `statusLine` en `~/.claude/settings.json`. Claude Code lo
//! ejecuta con un JSON por stdin; guardamos los límites en `paths::claude_limits()` y
//! no imprimimos nada, así Claude Code no muestra ninguna línea en la terminal (el dato
//! solo se ve en el lienzo).
//!
//! Nunca se pisa una línea de estado ajena, y antes de editar se guarda una copia del archivo.

use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::Context;
use lenz_protocol::{paths, ClaudeLimits, LimitWindow};
use serde_json::{json, Map, Value};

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
    if five.is_some() || week.is_some() {
        let saved = json!({
            "updatedMs": now_ms(),
            "fiveHour": five.as_ref().map(window_json),
            "sevenDay": week.as_ref().map(window_json),
        });
        let _ = write_atomic(&paths::claude_limits(), saved.to_string().as_bytes());
    }

    // Sin salida: Claude Code no dibuja ninguna línea de estado en la terminal.
}

/// Estado actual: si está conectado y los últimos límites recibidos.
pub fn status() -> ClaudeLimits {
    let (connected, conflict) = match read_settings() {
        Ok(settings) => match settings.get("statusLine") {
            None => (false, false),
            Some(line) => {
                let ours = is_ours(line);
                (ours, !ours)
            }
        },
        Err(_) => (false, false),
    };
    let saved: Option<Value> = fs::read_to_string(paths::claude_limits())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok());
    let now = now_ms();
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
    ClaudeLimits {
        connected,
        conflict,
        updated_ms: saved.as_ref().and_then(|s| s.get("updatedMs")?.as_i64()),
        five_hour: read("fiveHour"),
        seven_day: read("sevenDay"),
    }
}

/// Registra o quita la línea de estado de Lenz. No toca una línea de estado ajena.
pub fn set_enabled(enabled: bool) -> anyhow::Result<ClaudeLimits> {
    let path = settings_path().context("no se encontró la carpeta de Claude Code")?;
    let mut settings = read_settings().unwrap_or_else(|_| Value::Object(Map::new()));
    let obj = settings
        .as_object_mut()
        .context("~/.claude/settings.json no es un objeto JSON")?;

    match (enabled, obj.get("statusLine")) {
        (true, Some(line)) if !is_ours(line) => {
            anyhow::bail!("ya hay otra línea de estado en Claude Code; Lenz no la reemplaza")
        }
        (false, Some(line)) if !is_ours(line) => return Ok(status()),
        (false, None) => return Ok(status()),
        _ => {}
    }

    if path.exists() {
        let backup = path.with_extension("json.lenz-backup");
        fs::copy(&path, &backup)
            .with_context(|| format!("no se pudo respaldar {}", path.display()))?;
    }
    if enabled {
        obj.insert(
            "statusLine".into(),
            json!({ "type": "command", "command": statusline_command()?, "padding": 0 }),
        );
    } else {
        obj.remove("statusLine");
    }
    let text = serde_json::to_string_pretty(&settings)? + "\n";
    write_atomic(&path, text.as_bytes())?;
    tracing::info!(enabled, path = %path.display(), "línea de estado de Claude Code actualizada");
    Ok(status())
}

fn is_ours(line: &Value) -> bool {
    line.get("command")
        .and_then(Value::as_str)
        .is_some_and(|c| c.contains("lenz-daemon") && c.contains(FLAG))
}

/// Comando con la ruta de este mismo binario. Barras `/` también en Windows: Claude Code
/// corre los comandos con bash, y así la ruta sirve igual.
fn statusline_command() -> anyhow::Result<String> {
    let exe = std::env::current_exe()?;
    let exe = exe.to_string_lossy().replace('\\', "/");
    Ok(format!("\"{exe}\" {FLAG}"))
}

pub(crate) fn settings_path() -> Option<PathBuf> {
    let base = std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .or_else(|| dirs::home_dir().map(|h| h.join(".claude")))?;
    Some(base.join("settings.json"))
}

pub(crate) fn read_settings() -> anyhow::Result<Value> {
    let path = settings_path().context("sin carpeta de usuario")?;
    if !path.exists() {
        return Ok(Value::Object(Map::new()));
    }
    let text = fs::read_to_string(&path)?;
    Ok(serde_json::from_str(&text)?)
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
