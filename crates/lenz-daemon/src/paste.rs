//! Imágenes pegadas en una terminal: los agentes de CLI (Claude Code, Codex, Antigravity…) aceptan la
//! ruta de una imagen, así que se guarda en un archivo temporal y la UI escribe esa ruta en la
//! terminal. Las de más de [`MAX_AGE`] se borran al arrancar el daemon y cada vez que se pega una.
//!
//! Bloqueante: `ipc.rs` lo corre en `spawn_blocking`, igual que `files.rs`.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use anyhow::Context;
use lenz_protocol::frame::MAX_FRAME;

/// Formatos que acepta; cualquier otro se guarda como `png`.
const EXTENSIONS: [&str; 4] = ["png", "jpg", "gif", "webp"];
/// Tope de tamaño: tiene que caber en un frame del protocolo (16 MB) con margen.
pub const MAX_BYTES: usize = 12 * 1024 * 1024;
const _: () = assert!(MAX_BYTES < MAX_FRAME);
/// Antigüedad a partir de la cual se borra una imagen pegada. Antes no: un agente puede volver a
/// leerla durante la conversación.
const MAX_AGE: Duration = Duration::from_secs(2 * 24 * 60 * 60);
/// Solo se borran archivos con este prefijo (los que creó Lenz).
const PREFIX: &str = "pegada-";

static COUNTER: AtomicU64 = AtomicU64::new(0);

fn paste_dir() -> PathBuf {
    std::env::temp_dir().join("lenz-paste")
}

/// Guarda la imagen y devuelve su ruta absoluta.
pub fn save(bytes: &[u8], extension: &str) -> anyhow::Result<String> {
    anyhow::ensure!(!bytes.is_empty(), "la imagen está vacía");
    anyhow::ensure!(
        bytes.len() <= MAX_BYTES,
        "la imagen pesa más de {} MB",
        MAX_BYTES / (1024 * 1024)
    );
    let ext = if EXTENSIONS.contains(&extension) {
        extension
    } else {
        "png"
    };
    let dir = paste_dir();
    fs::create_dir_all(&dir).with_context(|| format!("no se pudo crear {}", dir.display()))?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or_default();
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    let path = dir.join(format!("{PREFIX}{stamp}-{n}.{ext}"));
    fs::write(&path, bytes).context("no se pudo guardar la imagen")?;
    tracing::debug!(path = %path.display(), "imagen pegada guardada");
    remove_old_in(&dir, SystemTime::now());
    Ok(path.to_string_lossy().into_owned())
}

/// Borra las imágenes pegadas de más de [`MAX_AGE`]. Se llama al arrancar el daemon.
pub fn remove_old() {
    remove_old_in(&paste_dir(), SystemTime::now());
}

fn remove_old_in(dir: &Path, now: SystemTime) {
    let Ok(entries) = fs::read_dir(dir) else {
        return; // Todavía no se ha pegado ninguna imagen.
    };
    let mut removed = 0;
    for entry in entries.flatten() {
        let name = entry.file_name();
        if !name.to_string_lossy().starts_with(PREFIX) {
            continue;
        }
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|modified| now.duration_since(modified).ok())
            .is_some_and(|age| age > MAX_AGE);
        if old && fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }
    if removed > 0 {
        tracing::info!(removed, "imágenes pegadas viejas borradas");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_with_a_known_extension() {
        let path = save(b"PNG-bytes", "exe").unwrap();
        assert!(path.ends_with(".png"));
        assert_eq!(fs::read(&path).unwrap(), b"PNG-bytes");
        let _ = fs::remove_file(path);
        assert!(save(b"", "png").is_err());
    }

    #[test]
    fn removes_only_old_pasted_images() {
        let dir = std::env::temp_dir().join(format!("lenz-paste-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let old = dir.join(format!("{PREFIX}vieja.png"));
        let fresh = dir.join(format!("{PREFIX}nueva.png"));
        let other = dir.join("ajeno.png");
        for path in [&old, &fresh, &other] {
            fs::write(path, b"x").unwrap();
        }
        let three_days_ago = SystemTime::now() - Duration::from_secs(3 * 24 * 60 * 60);
        for path in [&old, &other] {
            fs::File::options()
                .write(true)
                .open(path)
                .unwrap()
                .set_modified(three_days_ago)
                .unwrap();
        }

        remove_old_in(&dir, SystemTime::now());

        assert!(!old.exists(), "la vieja debió borrarse");
        assert!(fresh.exists(), "la nueva no se toca");
        assert!(other.exists(), "un archivo que no creó Lenz no se toca");
        let _ = fs::remove_dir_all(&dir);
    }
}
