//! Imagen de fondo del lienzo: un archivo en la carpeta de datos del daemon.
//! Solo se acepta PNG, JPG o WebP (por su contenido, no por la extensión).

use std::{fs, io, path::Path};

use anyhow::{bail, Context};

/// Tope de tamaño: tiene que caber holgado en un frame del protocolo (16 MB).
pub const MAX_BYTES: usize = 12 * 1024 * 1024;

/// Formato de la imagen según sus primeros bytes.
pub fn image_kind(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpeg")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

/// La imagen guardada, o `None` si no hay.
pub fn load(path: &Path) -> anyhow::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| format!("no se pudo leer {}", path.display())),
    }
}

/// Guarda la imagen (o la quita con `None`). Escribe en un temporal y lo renombra: nunca queda
/// una imagen a medias si el daemon se corta.
pub fn save(path: &Path, bytes: Option<&[u8]>) -> anyhow::Result<()> {
    let Some(bytes) = bytes else {
        return match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e).with_context(|| format!("no se pudo borrar {}", path.display())),
        };
    };
    if bytes.len() > MAX_BYTES {
        bail!("la imagen pesa más de 12 MB");
    }
    if image_kind(bytes).is_none() {
        bail!("la imagen tiene que ser PNG, JPG o WebP");
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).with_context(|| format!("no se pudo crear {}", dir.display()))?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes).with_context(|| format!("no se pudo escribir {}", tmp.display()))?;
    fs::rename(&tmp, path).with_context(|| format!("no se pudo guardar {}", path.display()))?;
    tracing::info!(bytes = bytes.len(), "fondo del lienzo guardado");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconoce_los_formatos_por_su_contenido() {
        assert_eq!(image_kind(b"\x89PNG\r\n\x1a\nresto"), Some("png"));
        assert_eq!(image_kind(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("jpeg"));
        assert_eq!(image_kind(b"RIFF\0\0\0\0WEBPVP8 "), Some("webp"));
        assert_eq!(image_kind(b"GIF89a"), None);
        assert_eq!(image_kind(b"<svg"), None);
    }

    #[test]
    fn guarda_reemplaza_y_quita() {
        let dir = std::env::temp_dir().join(format!("lenz-bg-test-{}", std::process::id()));
        let path = dir.join("canvas-background.img");
        assert_eq!(load(&path).unwrap(), None);

        save(&path, Some(b"\x89PNG\r\n\x1a\nuno")).unwrap();
        save(&path, Some(b"\x89PNG\r\n\x1a\ndos")).unwrap();
        assert_eq!(
            load(&path).unwrap().as_deref(),
            Some(&b"\x89PNG\r\n\x1a\ndos"[..])
        );

        assert!(save(&path, Some(b"no es una imagen")).is_err());
        save(&path, None).unwrap();
        save(&path, None).unwrap();
        assert_eq!(load(&path).unwrap(), None);
        let _ = fs::remove_dir_all(&dir);
    }
}
