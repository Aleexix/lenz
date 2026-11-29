//! Archivos para el explorador y el editor: listar carpetas, leer, guardar y consultar si un
//! archivo cambió en disco (para recargarlo cuando un agente lo edita).
//!
//! El daemon es la fuente de la verdad (ARQUITECTURA.md): la UI nunca toca el disco directo.
//! Todo aquí es bloqueante: `ipc.rs` lo corre en `spawn_blocking`, fuera del bucle del cliente,
//! para que leer un archivo grande no frene la entrada de las terminales.

use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use anyhow::Context;
use lenz_protocol::{frame::MAX_FRAME, DirEntry, FileContent};

/// Más que esto no se abre en el editor (un log gigante colgaría la UI).
pub const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;

/// Las imágenes de más de esto no se previsualizan. Tiene que caber en un frame del protocolo
/// (`MAX_FRAME`, 16 MB) con margen: un frame más grande no se puede mandar y corta la conexión.
pub const MAX_IMAGE_BYTES: u64 = 12 * 1024 * 1024;
const _: () = assert!(MAX_IMAGE_BYTES < MAX_FRAME as u64);

/// Carpetas que casi nunca se quieren recorrer y pesan mucho; se muestran pero no se abren solas.
const HEAVY_DIRS: &[&str] = &["node_modules", "target", ".git", "dist", "build", ".next"];

/// Extensiones que la vista previa sabe mostrar.
const IMAGE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg", "avif",
];

/// El archivo cambió en disco desde que se leyó (p. ej. lo editó un agente): no se pisa.
#[derive(Debug)]
pub struct ChangedOnDisk;

impl std::fmt::Display for ChangedOnDisk {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("el archivo cambió en disco mientras lo editabas")
    }
}

impl std::error::Error for ChangedOnDisk {}

fn absolute(path: &str) -> anyhow::Result<PathBuf> {
    let path = PathBuf::from(path);
    anyhow::ensure!(
        path.is_absolute(),
        "se esperaba una ruta absoluta: {}",
        path.display()
    );
    Ok(path)
}

/// Ruta para crear, renombrar o borrar: absoluta y sin `..` (nada de "salir" de la carpeta que
/// la UI cree estar tocando, aunque la ruta venga armada con texto de una nota o un enlace).
fn entry_path(path: &str) -> anyhow::Result<PathBuf> {
    let path = absolute(path)?;
    anyhow::ensure!(
        !path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir)),
        "ruta con '..': {}",
        path.display()
    );
    Ok(path)
}

/// Lo que se mueve o se manda a la papelera nunca es una raíz, una carpeta de primer nivel
/// (`C:\Windows`, `/Users`) ni la carpeta del usuario o una que la contenga: seguro es un error.
fn guard_removal(path: &Path) -> anyhow::Result<()> {
    let depth = path
        .components()
        .filter(|c| matches!(c, std::path::Component::Normal(_)))
        .count();
    anyhow::ensure!(depth >= 2, "no se puede tocar {}", path.display());
    if let Some(home) = dirs::home_dir() {
        anyhow::ensure!(
            !home.starts_with(path),
            "no se puede tocar {} (contiene la carpeta del usuario)",
            path.display()
        );
    }
    Ok(())
}

fn modified_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

/// Contenido de una carpeta: primero las carpetas, después los archivos, por nombre.
pub fn list_dir(path: &str) -> anyhow::Result<Vec<DirEntry>> {
    let dir = absolute(path)?;
    let mut entries: Vec<DirEntry> = fs::read_dir(&dir)
        .with_context(|| format!("no se pudo abrir {}", dir.display()))?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            // `file_type` no sigue enlaces; `metadata` sí (un enlace a carpeta es carpeta).
            let meta = fs::metadata(entry.path()).ok()?;
            Some(DirEntry {
                heavy: meta.is_dir() && HEAVY_DIRS.contains(&name.as_str()),
                is_dir: meta.is_dir(),
                size: if meta.is_dir() { 0 } else { meta.len() },
                name,
            })
        })
        .collect();
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

/// Lee un archivo de texto. Los binarios y los muy grandes no se cargan (`text: None`).
pub fn read_file(path: &str) -> anyhow::Result<FileContent> {
    let path = absolute(path)?;
    let meta =
        fs::metadata(&path).with_context(|| format!("no se pudo leer {}", path.display()))?;
    anyhow::ensure!(meta.is_file(), "{} no es un archivo", path.display());
    let modified = modified_ms(&meta);
    if meta.len() > MAX_FILE_BYTES {
        return Ok(FileContent {
            text: None,
            reason: Some(format!(
                "el archivo pesa {} MB; el editor abre hasta {} MB",
                meta.len() / (1024 * 1024),
                MAX_FILE_BYTES / (1024 * 1024)
            )),
            modified,
            size: meta.len(),
        });
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    fs::File::open(&path)?.read_to_end(&mut bytes)?;
    let (text, reason) = match decode_text(bytes) {
        Some(text) => (Some(text), None),
        None => (None, Some("es un archivo binario".to_string())),
    };
    Ok(FileContent {
        text,
        reason,
        modified,
        size: meta.len(),
    })
}

/// Bytes de una imagen para la vista previa. Solo imágenes, y hasta [`MAX_IMAGE_BYTES`].
pub fn read_image(path: &str) -> anyhow::Result<Vec<u8>> {
    let path = absolute(path)?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    anyhow::ensure!(
        IMAGE_EXTENSIONS.contains(&ext.as_str()),
        "{} no es una imagen",
        path.display()
    );
    let meta =
        fs::metadata(&path).with_context(|| format!("no se pudo leer {}", path.display()))?;
    anyhow::ensure!(meta.is_file(), "{} no es un archivo", path.display());
    anyhow::ensure!(
        meta.len() <= MAX_IMAGE_BYTES,
        "la imagen pesa {} MB; la vista previa abre hasta {} MB",
        meta.len() / (1024 * 1024),
        MAX_IMAGE_BYTES / (1024 * 1024)
    );
    fs::read(&path).with_context(|| format!("no se pudo leer {}", path.display()))
}

/// Texto UTF-8 (con o sin BOM). `None` si parece binario.
fn decode_text(mut bytes: Vec<u8>) -> Option<String> {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        bytes.drain(..3);
    }
    // Un byte nulo en el principio es la señal clásica de binario.
    if bytes.iter().take(8000).any(|&b| b == 0) {
        return None;
    }
    String::from_utf8(bytes).ok()
}

/// Guarda un archivo. Si `expected_modified` no coincide con el disco, alguien más (p. ej. un
/// agente) lo cambió mientras se editaba: no se pisa y devuelve [`ChangedOnDisk`].
pub fn write_file(path: &str, text: &str, expected_modified: Option<i64>) -> anyhow::Result<i64> {
    let path = absolute(path)?;
    if let Ok(meta) = fs::metadata(&path) {
        if expected_modified.is_some_and(|expected| modified_ms(&meta) != expected) {
            return Err(ChangedOnDisk.into());
        }
        // En Unix el renombrado pasaría por encima del permiso: se respeta a mano.
        anyhow::ensure!(
            !meta.permissions().readonly(),
            "{} es de solo lectura",
            path.display()
        );
    }
    // Un enlace simbólico se guarda en su destino: reemplazarlo lo convertiría en una copia.
    let target = if fs::symlink_metadata(&path).is_ok_and(|m| m.file_type().is_symlink()) {
        fs::canonicalize(&path)
            .with_context(|| format!("no se pudo seguir el enlace {}", path.display()))?
    } else {
        path
    };
    write_atomic(&target, text.as_bytes())?;
    Ok(modified_ms(&fs::metadata(&target)?))
}

/// Fecha de modificación (ms Unix), o `None` si el archivo ya no existe.
pub fn modified(path: &str) -> anyhow::Result<Option<i64>> {
    let path = absolute(path)?;
    Ok(fs::metadata(&path).ok().map(|m| modified_ms(&m)))
}

/// Crea un archivo vacío o una carpeta. Falla si ya existe algo con ese nombre: nunca pisa.
pub fn create_entry(path: &str, dir: bool) -> anyhow::Result<()> {
    let path = entry_path(path)?;
    if dir {
        fs::create_dir(&path)
    } else {
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map(|_| ())
    }
    .with_context(|| format!("no se pudo crear {}", path.display()))
}

/// Renombra o mueve. Falla si el destino ya existe, salvo que sea el mismo archivo con otras
/// mayúsculas (`nota.md` → `Nota.md` en Windows y macOS, que no las distinguen).
pub fn rename_entry(from: &str, to: &str) -> anyhow::Result<()> {
    let from = entry_path(from)?;
    let to = entry_path(to)?;
    guard_removal(&from)?;
    anyhow::ensure!(
        fs::symlink_metadata(&from).is_ok(),
        "{} ya no existe",
        from.display()
    );
    if fs::symlink_metadata(&to).is_ok() {
        let same = fs::canonicalize(&from).ok() == fs::canonicalize(&to).ok();
        anyhow::ensure!(same, "ya existe {}", to.display());
    }
    fs::rename(&from, &to)
        .with_context(|| format!("no se pudo renombrar {} a {}", from.display(), to.display()))
}

/// Manda un archivo o carpeta a la papelera del sistema (se puede recuperar desde ahí).
pub fn trash_entry(path: &str) -> anyhow::Result<()> {
    let path = entry_path(path)?;
    // Nunca una raíz, una carpeta de primer nivel ni la del usuario: seguro es un error.
    guard_removal(&path)?;
    anyhow::ensure!(
        fs::symlink_metadata(&path).is_ok(),
        "{} ya no existe",
        path.display()
    );
    let target = path.clone();
    // En un hilo propio: en Windows la papelera usa COM, que se inicia por hilo, y así no choca
    // con lo que haya hecho antes el hilo del pool que atiende el pedido.
    std::thread::spawn(move || move_to_trash(&target))
        .join()
        .map_err(|_| anyhow::anyhow!("la papelera del sistema falló"))?
        .with_context(|| format!("no se pudo mandar {} a la papelera", path.display()))
}

#[cfg(target_os = "macos")]
fn move_to_trash(path: &Path) -> Result<(), trash::Error> {
    use trash::macos::{DeleteMethod, TrashContextExtMacos};
    // NSFileManager en lugar del Finder: el Finder pide permiso para que el daemon lo controle.
    let mut ctx = trash::TrashContext::default();
    ctx.set_delete_method(DeleteMethod::NsFileManager);
    ctx.delete(path)
}

#[cfg(not(target_os = "macos"))]
fn move_to_trash(path: &Path) -> Result<(), trash::Error> {
    trash::delete(path)
}

/// Escribe en un archivo temporal al lado y lo renombra encima: si algo falla a mitad, el
/// original queda intacto. El temporal toma los permisos del original (un script ejecutable
/// sigue siéndolo).
fn write_atomic(path: &Path, bytes: &[u8]) -> anyhow::Result<()> {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".lenz-tmp");
    let tmp = path.with_file_name(name);
    let result = (|| -> anyhow::Result<()> {
        fs::write(&tmp, bytes)
            .with_context(|| format!("no se pudo escribir {}", path.display()))?;
        if let Ok(meta) = fs::metadata(path) {
            fs::set_permissions(&tmp, meta.permissions()).with_context(|| {
                format!("no se pudieron copiar los permisos de {}", path.display())
            })?;
        }
        fs::rename(&tmp, path).with_context(|| format!("no se pudo guardar {}", path.display()))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

#[cfg(test)]
mod tests {
    #[test]
    fn refuses_dangerous_entry_paths() {
        use super::{entry_path, guard_removal};
        let base = std::env::temp_dir();
        let up = base.join("notas").join("..").join("otra.md");
        assert!(entry_path(&up.to_string_lossy()).is_err());
        assert!(entry_path("notas/relativa.md").is_err());
        let ok = base.join("lenz-notas").join("idea.md");
        assert!(entry_path(&ok.to_string_lossy()).is_ok());
        // Raíces, carpetas de primer nivel y la del usuario (o una que la contenga): no.
        let root = std::path::PathBuf::from(if cfg!(windows) { "C:\\" } else { "/" });
        assert!(guard_removal(&root).is_err());
        assert!(guard_removal(&root.join("Windows")).is_err());
        if let Some(home) = dirs::home_dir() {
            assert!(guard_removal(&home).is_err());
            assert!(guard_removal(home.parent().unwrap_or(&home)).is_err());
            assert!(guard_removal(&home.join("Notas").join("idea.md")).is_ok());
        }
    }

    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lenz-files-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn lists_folders_first_and_marks_heavy_ones() {
        let dir = temp_dir("list");
        fs::create_dir(dir.join("node_modules")).unwrap();
        fs::create_dir(dir.join("src")).unwrap();
        fs::write(dir.join("B.txt"), "b").unwrap();
        fs::write(dir.join("a.txt"), "aa").unwrap();
        let entries = list_dir(dir.to_str().unwrap()).unwrap();
        let names: Vec<_> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["node_modules", "src", "a.txt", "B.txt"]);
        assert!(entries[0].heavy && !entries[1].heavy);
        assert_eq!(entries[2].size, 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_images_only() {
        let dir = temp_dir("image");
        let png = dir.join("Logo.PNG");
        fs::write(&png, b"PNG-bytes").unwrap();
        assert_eq!(read_image(png.to_str().unwrap()).unwrap(), b"PNG-bytes");
        let txt = dir.join("notas.txt");
        fs::write(&txt, "hola").unwrap();
        assert!(read_image(txt.to_str().unwrap()).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_text_and_refuses_binaries() {
        let dir = temp_dir("read");
        let text = dir.join("index.html");
        fs::write(&text, b"\xEF\xBB\xBF<h1>hola</h1>").unwrap();
        let read = read_file(text.to_str().unwrap()).unwrap();
        assert_eq!(read.text.as_deref(), Some("<h1>hola</h1>"));

        let bin = dir.join("logo.png");
        fs::write(&bin, [0x89, b'P', b'N', b'G', 0, 0, 1]).unwrap();
        let read = read_file(bin.to_str().unwrap()).unwrap();
        assert!(read.text.is_none() && read.reason.is_some());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_refuses_if_changed_on_disk() {
        let dir = temp_dir("write");
        let file = dir.join("app.ts");
        fs::write(&file, "v1").unwrap();
        let path = file.to_str().unwrap();
        let before = read_file(path).unwrap().modified;

        let after = write_file(path, "v2", Some(before)).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "v2");

        // Un "agente" lo cambia; guardar con la fecha vieja no lo pisa.
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(&file, "del agente").unwrap();
        let err = write_file(path, "v3", Some(after)).unwrap_err();
        assert!(err.is::<ChangedOnDisk>());
        assert_eq!(fs::read_to_string(&file).unwrap(), "del agente");
        assert!(!dir.join("app.ts.lenz-tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_keeps_read_only_flag() {
        let dir = temp_dir("perms");
        let file = dir.join("notes.txt");
        fs::write(&file, "v1").unwrap();
        let mut perms = fs::metadata(&file).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&file, perms.clone()).unwrap();
        // Solo lectura: no se puede guardar, y el original no se toca ni queda el temporal.
        assert!(write_file(file.to_str().unwrap(), "v2", None).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "v1");
        assert!(!dir.join("notes.txt.lenz-tmp").exists());
        #[allow(clippy::permissions_set_readonly_false)]
        perms.set_readonly(false);
        fs::set_permissions(&file, perms).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn save_keeps_executable_bit_and_symlinks() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let dir = temp_dir("unix");
        let script = dir.join("deploy.sh");
        fs::write(&script, "echo v1").unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        write_file(script.to_str().unwrap(), "echo v2", None).unwrap();
        let mode = fs::metadata(&script).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o755);

        let link = dir.join("link.sh");
        symlink(&script, &link).unwrap();
        write_file(link.to_str().unwrap(), "echo v3", None).unwrap();
        assert!(fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(fs::read_to_string(&script).unwrap(), "echo v3");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn creates_and_renames_without_overwriting() {
        let dir = temp_dir("create");
        let note = dir.join("nota.md");
        let path = note.to_str().unwrap();
        create_entry(path, false).unwrap();
        assert!(
            create_entry(path, false).is_err(),
            "no pisa un archivo que ya existe"
        );
        create_entry(dir.join("carpeta").to_str().unwrap(), true).unwrap();
        assert!(dir.join("carpeta").is_dir());

        let other = dir.join("otra.md");
        fs::write(&other, "otra").unwrap();
        assert!(rename_entry(path, other.to_str().unwrap()).is_err());
        assert_eq!(fs::read_to_string(&other).unwrap(), "otra");

        let moved = dir.join("carpeta").join("movida.md");
        rename_entry(path, moved.to_str().unwrap()).unwrap();
        assert!(moved.exists() && !note.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_relative_paths() {
        assert!(list_dir("src").is_err());
        assert!(read_file("README.md").is_err());
    }
}
