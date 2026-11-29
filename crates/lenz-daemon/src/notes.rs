//! Bóveda de notas de la vista Notas: una carpeta de `.md`, compatible con Obsidian.
//!
//! - [`list`] recorre la bóveda entera (notas y carpetas) para el árbol de la UI.
//! - [`Watcher`] la vigila con los avisos del sistema (`notify`: ReadDirectoryChangesW en
//!   Windows, FSEvents en macOS) y manda [`Event::NotesChanged`] cuando algo cambia, lo cambie
//!   Lenz, Obsidian o un agente. Ver ADR 0009.
//! - [`links`] lee los enlaces que salen de cada nota (`[[nota]]` y `[texto](nota.md)`), para
//!   los enlaces entrantes y para arreglarlos al renombrar. Ver ADR 0010.
//!
//! Leer, guardar, crear, renombrar y borrar notas usa lo genérico de `files.rs`.

use std::{
    collections::BTreeSet,
    fs,
    path::{Component, Path, PathBuf},
    time::{Duration, UNIX_EPOCH},
};

use anyhow::Context;
use lenz_protocol::{Event, NoteEntry, NoteLink, NoteLinks, NoteMatch};
use notify::{RecommendedWatcher, RecursiveMode, Watcher as _};
use tokio::sync::{broadcast, mpsc};

/// Tope de entradas del árbol: una carpeta equivocada (el disco entero) no cuelga a nadie.
const MAX_ENTRIES: usize = 20_000;
/// Profundidad máxima de carpetas que se recorre.
const MAX_DEPTH: usize = 32;
/// Los cambios que llegan juntos (guardar, un `git pull`) se agrupan en un solo aviso.
const DEBOUNCE: Duration = Duration::from_millis(250);

/// Carpetas que no son notas aunque no empiecen con punto.
const SKIPPED_DIRS: &[&str] = &["node_modules"];

/// ¿Se salta este nombre? Lo oculto (`.obsidian`, `.git`, `.trash`) y los temporales de Lenz.
fn skipped(name: &str) -> bool {
    name.starts_with('.') || SKIPPED_DIRS.contains(&name) || name.ends_with(".lenz-tmp")
}

fn is_note(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("md"))
}

fn modified_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

/// `relative` con `/` (el formato del protocolo), o `None` si sale de la bóveda.
fn to_slash(relative: &Path) -> Option<String> {
    let mut parts = Vec::new();
    for component in relative.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),
            Component::CurDir => {}
            _ => return None,
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

fn vault_dir(vault: &str) -> anyhow::Result<PathBuf> {
    let dir = PathBuf::from(vault);
    anyhow::ensure!(
        dir.is_absolute(),
        "se esperaba una ruta absoluta: {}",
        dir.display()
    );
    anyhow::ensure!(dir.is_dir(), "no existe la carpeta {}", dir.display());
    Ok(dir)
}

/// Notas y carpetas de la bóveda, recorrida entera. Primero las carpetas de cada nivel; el orden
/// final lo arma la UI. No sigue enlaces a carpetas (podrían dar vueltas para siempre).
pub fn list(vault: &str) -> anyhow::Result<Vec<NoteEntry>> {
    let root = vault_dir(vault)?;
    let mut out = Vec::new();
    let mut pending = vec![(root.clone(), 0usize)];
    while let Some((dir, depth)) = pending.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            // Una subcarpeta sin permiso no tumba la bóveda entera.
            Err(e) if dir != root => {
                tracing::debug!(dir = %dir.display(), error = %e, "carpeta de notas ilegible");
                continue;
            }
            Err(e) => return Err(e).with_context(|| format!("no se pudo abrir {}", dir.display())),
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if skipped(&name) {
                continue;
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let path = entry.path();
            let Some(relative) = path.strip_prefix(&root).ok().and_then(to_slash) else {
                continue;
            };
            if kind.is_dir() {
                out.push(NoteEntry {
                    path: relative,
                    is_dir: true,
                    modified: 0,
                });
                if depth < MAX_DEPTH {
                    pending.push((path, depth + 1));
                }
            } else if is_note(&name) {
                // `metadata` sigue el enlace: una nota enlazada es una nota.
                let Ok(meta) = fs::metadata(&path) else {
                    continue;
                };
                if !meta.is_file() {
                    continue;
                }
                out.push(NoteEntry {
                    path: relative,
                    is_dir: false,
                    modified: modified_ms(&meta),
                });
            }
            if out.len() >= MAX_ENTRIES {
                tracing::warn!(
                    vault,
                    "la bóveda tiene demasiadas entradas; se corta la lista"
                );
                return Ok(out);
            }
        }
    }
    Ok(out)
}

/// Una nota más grande que esto no se lee para buscar enlaces (como el tope del editor).
const MAX_NOTE_BYTES: u64 = 2 * 1024 * 1024;
/// Largo máximo del contexto de un enlace (la línea donde está), en caracteres.
const CONTEXT_CHARS: usize = 160;

/// Enlaces que salen de las notas de la bóveda: de todas, o solo de `paths` (relativas, con `/`).
/// Las que no existen o no se pueden leer no vienen (así la UI sabe que se borraron).
pub fn links(vault: &str, paths: Option<&[String]>) -> anyhow::Result<Vec<NoteLinks>> {
    let root = vault_dir(vault)?;
    let wanted: Vec<String> = match paths {
        Some(paths) => paths
            .iter()
            .filter(|p| is_note(p) && !p.split('/').any(|part| part == ".." || skipped(part)))
            .cloned()
            .collect(),
        None => list(vault)?
            .into_iter()
            .filter(|e| !e.is_dir)
            .map(|e| e.path)
            .collect(),
    };
    Ok(wanted
        .into_iter()
        .filter_map(|path| {
            let file = path
                .split('/')
                .fold(root.clone(), |dir, part| dir.join(part));
            let meta = fs::metadata(&file).ok().filter(|m| m.is_file())?;
            if meta.len() > MAX_NOTE_BYTES {
                return Some(NoteLinks {
                    path,
                    links: Vec::new(),
                    category: None,
                    zone: None,
                });
            }
            let bytes = fs::read(&file).ok()?;
            let text = String::from_utf8_lossy(&bytes);
            Some(NoteLinks {
                links: parse_links(&text),
                category: parse_category(&text),
                zone: parse_zone(&text),
                path,
            })
        })
        .collect())
}

/// Coincidencias por nota, como mucho (así una nota con la palabra en cada línea no llena todo).
const MATCHES_PER_NOTE: usize = 3;

/// Busca `query` en el texto de las notas, sin distinguir mayúsculas. Con menos de 2 letras no
/// busca nada. Lee las notas una por una (las de más de 2 MB no) y corta al llegar a `limit`.
pub fn search(vault: &str, query: &str, limit: usize) -> anyhow::Result<Vec<NoteMatch>> {
    let needle = query.trim().to_lowercase();
    if needle.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let root = vault_dir(vault)?;
    let mut out = Vec::new();
    for entry in list(vault)?.into_iter().filter(|e| !e.is_dir) {
        let file = entry
            .path
            .split('/')
            .fold(root.clone(), |dir, part| dir.join(part));
        let Ok(meta) = fs::metadata(&file) else {
            continue;
        };
        if meta.len() > MAX_NOTE_BYTES {
            continue;
        }
        let Ok(bytes) = fs::read(&file) else {
            continue;
        };
        let text = String::from_utf8_lossy(&bytes);
        let mut found = 0;
        for (index, line) in text.lines().enumerate() {
            let Some(at) = find_ignoring_case(line, &needle) else {
                continue;
            };
            out.push(NoteMatch {
                path: entry.path.clone(),
                line: index as u32 + 1,
                context: snippet(line, at),
            });
            found += 1;
            if found >= MATCHES_PER_NOTE || out.len() >= limit {
                break;
            }
        }
        if out.len() >= limit {
            break;
        }
    }
    Ok(out)
}

/// Posición (en caracteres) donde aparece `needle` (ya en minúsculas) dentro de `line`.
fn find_ignoring_case(line: &str, needle: &str) -> Option<usize> {
    let lower: Vec<char> = line.chars().flat_map(char::to_lowercase).collect();
    let wanted: Vec<char> = needle.chars().collect();
    if wanted.is_empty() || lower.len() < wanted.len() {
        return None;
    }
    // Las mayúsculas que se vuelven más de una letra al pasar a minúsculas son raras: si pasa,
    // la posición puede correrse un poco, pero solo afecta al recorte del contexto.
    (0..=lower.len() - wanted.len()).find(|&i| lower[i..i + wanted.len()] == wanted[..])
}

/// La línea alrededor de la coincidencia, recortada a `CONTEXT_CHARS` con `…` si hace falta.
fn snippet(line: &str, at: usize) -> String {
    let chars: Vec<char> = line.trim_end().chars().collect();
    if chars.len() <= CONTEXT_CHARS {
        return chars.iter().collect::<String>().trim_start().to_string();
    }
    let start = at
        .saturating_sub(CONTEXT_CHARS / 3)
        .min(chars.len() - CONTEXT_CHARS);
    let end = start + CONTEXT_CHARS;
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    out.extend(&chars[start..end]);
    if end < chars.len() {
        out.push('…');
    }
    out.trim_start().to_string()
}

/// Categoría de la nota: la propiedad `categoria:` (o `categoría:` / `category:`) del frontmatter.
pub fn parse_category(text: &str) -> Option<String> {
    frontmatter_value(text, &["categoria", "categoría", "category"])
}

/// Cuadrante del grafo donde se dejó la nota: la propiedad `zona:` (o `zone:`) del frontmatter.
pub fn parse_zone(text: &str) -> Option<String> {
    frontmatter_value(text, &["zona", "zone"])
}

/// Valor de la primera de `keys` en el frontmatter, el bloque entre `---` al principio del
/// archivo, como en Obsidian. Las claves no distinguen mayúsculas. Acepta el valor entre comillas
/// o como lista (`[ideas]`, o `- ideas` en la línea siguiente): vale el primero.
fn frontmatter_value(text: &str, keys: &[&str]) -> Option<String> {
    let mut lines = text.trim_start_matches('\u{feff}').lines().peekable();
    if lines.next()?.trim_end() != "---" {
        return None;
    }
    let clean = |value: &str| {
        let value = value.trim().trim_start_matches('[').trim_end_matches(']');
        let value = value.split(',').next().unwrap_or("").trim();
        let value = value.trim_matches(|c| c == '"' || c == '\'').trim();
        (!value.is_empty()).then(|| value.to_string())
    };
    while let Some(line) = lines.next() {
        let line = line.trim_end();
        if line == "---" || line == "..." {
            return None;
        }
        let Some((key, value)) = line.split_once(':') else {
            continue;
        };
        let key = key.trim().to_lowercase();
        if !keys.contains(&key.as_str()) {
            continue;
        }
        if let Some(found) = clean(value) {
            return Some(found);
        }
        // Lista en bloque: `categoria:` y debajo `  - ideas`.
        return lines
            .peek()
            .and_then(|next| next.trim().strip_prefix("- "))
            .and_then(clean);
    }
    None
}

/// Busca `[[destino]]` y `[texto](destino.md)` fuera de los bloques y trozos de código.
pub fn parse_links(text: &str) -> Vec<NoteLink> {
    let mut out = Vec::new();
    let mut fence: Option<&str> = None;
    for (index, line) in text.lines().enumerate() {
        let trimmed = line.trim_start();
        let marker = ["```", "~~~"].into_iter().find(|m| trimmed.starts_with(m));
        match (fence, marker) {
            (None, Some(m)) => {
                fence = Some(m);
                continue;
            }
            (Some(open), Some(m)) if open == m => {
                fence = None;
                continue;
            }
            (Some(_), _) => continue,
            _ => {}
        }
        let found = line_links(&mask_inline_code(line));
        if found.is_empty() {
            continue;
        }
        let context = context_of(line);
        for (target, markdown) in found {
            out.push(NoteLink {
                target,
                markdown,
                line: index as u32 + 1,
                context: context.clone(),
            });
        }
    }
    out
}

/// La línea con los trozos `` `código` `` tapados por espacios (mismo largo en bytes).
fn mask_inline_code(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut inside = false;
    for ch in line.chars() {
        if ch == '`' {
            inside = !inside;
            out.push(' ');
        } else if inside {
            out.extend(std::iter::repeat_n(' ', ch.len_utf8()));
        } else {
            out.push(ch);
        }
    }
    out
}

/// Enlaces de una línea, en orden: `(destino, es_markdown)`.
fn line_links(line: &str) -> Vec<(String, bool)> {
    let mut out = Vec::new();
    let mut rest = line;
    loop {
        let wiki = rest.find("[[");
        let md = rest.find("](");
        match (wiki, md) {
            (Some(w), m) if m.is_none_or(|m| w < m) => {
                let after = &rest[w + 2..];
                let Some(end) = after.find("]]") else { break };
                let inner = &after[..end];
                if !inner.contains('[') {
                    let target = inner.split('|').next().unwrap_or_default();
                    let target = target.split('#').next().unwrap_or_default().trim();
                    if !target.is_empty() {
                        out.push((target.to_string(), false));
                    }
                }
                rest = &after[end + 2..];
            }
            (_, Some(m)) => {
                let after = &rest[m + 2..];
                let (raw, consumed) = if let Some(inner) = after.strip_prefix('<') {
                    let Some(end) = inner.find('>') else { break };
                    (&inner[..end], end + 2)
                } else {
                    let Some(end) = after.find(')') else { break };
                    // `[a](b.md "título")`: el destino termina en el primer espacio.
                    (after[..end].split(' ').next().unwrap_or_default(), end + 1)
                };
                if let Some(target) = markdown_target(raw) {
                    out.push((target, true));
                }
                rest = &after[consumed..];
            }
            _ => break,
        }
    }
    out
}

/// El destino de un enlace Markdown si apunta a una nota local (`.md`), ya decodificado.
fn markdown_target(raw: &str) -> Option<String> {
    let path = raw.split('#').next().unwrap_or_default().trim();
    // `http:`, `mailto:`… no son notas; una ruta absoluta (`C:`, `/`) tampoco es de la bóveda.
    if path.is_empty() || path.contains(':') || path.starts_with('/') {
        return None;
    }
    let decoded = percent_decode(path);
    is_note(&decoded).then_some(decoded)
}

/// `%20` → espacio, `%C3%AD` → `í`. Lo que no es un escape válido queda igual.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = text
                .get(i + 1..i + 3)
                .and_then(|h| u8::from_str_radix(h, 16).ok());
            if let Some(byte) = hex {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn context_of(line: &str) -> String {
    let trimmed = line.trim();
    if trimmed.chars().count() <= CONTEXT_CHARS {
        return trimmed.to_string();
    }
    let mut cut: String = trimmed.chars().take(CONTEXT_CHARS).collect();
    cut.push('…');
    cut
}

/// Vigila una bóveda mientras viva. Al soltarlo deja de vigilar (y su tarea termina sola).
pub struct Watcher {
    pub vault: String,
    _watcher: RecommendedWatcher,
}

impl Watcher {
    /// Empieza a vigilar `vault`. Los avisos salen por `events` como [`Event::NotesChanged`].
    pub fn start(vault: &str, events: broadcast::Sender<Event>) -> anyhow::Result<Self> {
        let root = vault_dir(vault)?;
        // FSEvents informa la ruta real (`/private/var/…` en lugar de `/var/…`): se prueban las dos.
        let canonical = fs::canonicalize(&root).ok().filter(|c| c != &root);
        let (tx, rx) = mpsc::unbounded_channel::<Vec<PathBuf>>();
        let mut watcher =
            notify::recommended_watcher(move |res: notify::Result<notify::Event>| match res {
                Ok(event) if !event.paths.is_empty() => {
                    let _ = tx.send(event.paths);
                }
                Ok(_) => {}
                Err(e) => tracing::debug!(error = %e, "aviso de la bóveda con error"),
            })
            .context("no se pudo crear el vigilante de notas")?;
        watcher
            .watch(&root, RecursiveMode::Recursive)
            .with_context(|| format!("no se pudo vigilar {}", root.display()))?;
        tokio::spawn(forward(vault.to_string(), root, canonical, rx, events));
        tracing::info!(vault, "vigilando la bóveda de notas");
        Ok(Self {
            vault: vault.to_string(),
            _watcher: watcher,
        })
    }
}

/// Agrupa los avisos del sistema y los reenvía a los clientes, ya filtrados y relativos.
async fn forward(
    vault: String,
    root: PathBuf,
    canonical: Option<PathBuf>,
    mut rx: mpsc::UnboundedReceiver<Vec<PathBuf>>,
    events: broadcast::Sender<Event>,
) {
    let relative = |path: &Path| -> Option<String> {
        let rel = path
            .strip_prefix(&root)
            .ok()
            .or_else(|| canonical.as_ref().and_then(|c| path.strip_prefix(c).ok()))?;
        let rel = to_slash(rel)?;
        // Nada de lo que vive dentro de una carpeta oculta (`.obsidian/workspace.json` cambia
        // a cada rato con Obsidian abierto).
        (!rel.split('/').any(skipped)).then_some(rel)
    };
    // Sin canal (se soltó el `Watcher`), la tarea termina.
    while let Some(first) = rx.recv().await {
        let mut paths = BTreeSet::new();
        paths.extend(first.iter().filter_map(|p| relative(p)));
        let deadline = tokio::time::sleep(DEBOUNCE);
        tokio::pin!(deadline);
        loop {
            tokio::select! {
                more = rx.recv() => match more {
                    Some(more) => paths.extend(more.iter().filter_map(|p| relative(p))),
                    None => return,
                },
                _ = &mut deadline => break,
            }
        }
        if paths.is_empty() {
            continue;
        }
        let _ = events.send(Event::NotesChanged {
            vault: vault.clone(),
            paths: paths.into_iter().collect(),
        });
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_the_category_from_the_frontmatter() {
        use super::parse_category;
        let cat = |text: &str| parse_category(text);
        assert_eq!(
            cat("---\ncategoria: Ideas\n---\n# Hola").as_deref(),
            Some("Ideas")
        );
        assert_eq!(
            cat("---\r\ntitle: x\r\ncategory: \"proyectos\"\r\n---\r\n").as_deref(),
            Some("proyectos")
        );
        assert_eq!(
            cat("---\ncategoría: [notas, otra]\n---").as_deref(),
            Some("notas")
        );
        assert_eq!(
            cat("---\ncategoria:\n  - referencias\n---").as_deref(),
            Some("referencias")
        );
        assert_eq!(
            cat("\u{feff}---\ncategoria: ideas\n---").as_deref(),
            Some("ideas")
        );
        // Fuera del frontmatter no cuenta.
        assert_eq!(cat("# Nota\ncategoria: ideas"), None);
        assert_eq!(cat("---\ntitle: x\n---\ncategoria: ideas"), None);
        assert_eq!(cat("---\ncategoria:   \n---"), None);
    }

    #[test]
    fn searches_inside_notes() {
        let dir = std::env::temp_dir().join(format!("lenz-notes-search-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("ideas")).unwrap();
        fs::write(
            dir.join("Inicio.md"),
            "# Inicio\nHablamos del Daemon hoy.\n",
        )
        .unwrap();
        fs::write(
            dir.join("ideas").join("otra.md"),
            "nada que ver\nEl daemon y el DAEMON\n",
        )
        .unwrap();
        let vault = dir.to_string_lossy().to_string();
        let found = super::search(&vault, "daemon", 100).unwrap();
        let mut paths: Vec<_> = found.iter().map(|m| (m.path.as_str(), m.line)).collect();
        paths.sort();
        assert_eq!(paths, vec![("Inicio.md", 2), ("ideas/otra.md", 2)]);
        assert!(super::search(&vault, "d", 100).unwrap().is_empty());
        assert_eq!(super::search(&vault, "daemon", 1).unwrap().len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn trims_long_lines_around_the_match() {
        let line = format!("{}aguja{}", "x".repeat(300), "y".repeat(300));
        let at = super::find_ignoring_case(&line, "aguja").unwrap();
        let cut = super::snippet(&line, at);
        assert!(cut.starts_with('…') && cut.ends_with('…'));
        assert!(cut.contains("aguja"));
        assert_eq!(super::find_ignoring_case("Hola MUNDO", "mundo"), Some(5));
    }

    #[test]
    fn reads_the_zone_from_the_frontmatter() {
        use super::parse_zone;
        let text = "---\ncategoria: ideas\nzona: \"Laboratorio\"\n---\n# Hola";
        assert_eq!(parse_zone(text).as_deref(), Some("Laboratorio"));
        assert_eq!(
            parse_zone("---\nZone: Ideas\n---").as_deref(),
            Some("Ideas")
        );
        assert_eq!(parse_zone("---\ncategoria: ideas\n---"), None);
    }

    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lenz-notes-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn lists_notes_and_folders_but_not_hidden_ones() {
        let dir = temp_dir("list");
        fs::create_dir_all(dir.join(".obsidian")).unwrap();
        fs::write(dir.join(".obsidian").join("app.json"), "{}").unwrap();
        fs::create_dir_all(dir.join("Proyectos").join("Lenz")).unwrap();
        fs::write(dir.join("Inicio.md"), "# hola").unwrap();
        fs::write(dir.join("imagen.png"), "png").unwrap();
        fs::write(dir.join("Proyectos").join("Lenz").join("Ideas.MD"), "ideas").unwrap();
        fs::write(dir.join("Inicio.md.lenz-tmp"), "a medio guardar").unwrap();

        let mut entries = list(dir.to_str().unwrap()).unwrap();
        entries.sort_by(|a, b| a.path.cmp(&b.path));
        let paths: Vec<_> = entries
            .iter()
            .map(|e| (e.path.as_str(), e.is_dir))
            .collect();
        assert_eq!(
            paths,
            [
                ("Inicio.md", false),
                ("Proyectos", true),
                ("Proyectos/Lenz", true),
                ("Proyectos/Lenz/Ideas.MD", false),
            ]
        );
        assert!(entries[0].modified > 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn finds_wiki_and_markdown_links_outside_code() {
        let text = [
            "Ver [[Lenz]] y [[Proyectos/Hoja de ruta#Fase 2|la hoja]].",
            "Un [enlace](Recursos/Gu%C3%ADa%20de%20Markdown.md#texto) y [web](https://x.dev/a.md).",
            "`[[no es enlace]]` y ![[imagen.png]]",
            "```",
            "[[tampoco]]",
            "```",
            "[[#solo sección]] [otro](<Ideas sueltas.md>) y 100%",
        ]
        .join("\n");
        let links = parse_links(&text);
        let found: Vec<_> = links
            .iter()
            .map(|l| (l.target.as_str(), l.markdown, l.line))
            .collect();
        assert_eq!(
            found,
            [
                ("Lenz", false, 1),
                ("Proyectos/Hoja de ruta", false, 1),
                ("Recursos/Guía de Markdown.md", true, 2),
                ("imagen.png", false, 3),
                ("Ideas sueltas.md", true, 7),
            ]
        );
        assert!(links[0].context.starts_with("Ver [[Lenz]]"));
    }

    #[test]
    fn reads_links_of_some_or_all_notes() {
        let dir = temp_dir("links");
        fs::create_dir_all(dir.join("a")).unwrap();
        fs::write(dir.join("Inicio.md"), "[[Nota]]").unwrap();
        fs::write(dir.join("a").join("Nota.md"), "[volver](../Inicio.md)").unwrap();
        let vault = dir.to_str().unwrap();
        let mut all = links(vault, None).unwrap();
        all.sort_by(|a, b| a.path.cmp(&b.path));
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].path, "Inicio.md");
        assert_eq!(all[1].links[0].target, "../Inicio.md");
        let asked = [
            "a/Nota.md".to_string(),
            "borrada.md".to_string(),
            "../x.md".to_string(),
        ];
        assert_eq!(links(vault, Some(&asked)).unwrap().len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_missing_or_relative_vaults() {
        assert!(list("notas").is_err());
        let missing = std::env::temp_dir().join("lenz-notes-no-existe-nunca");
        assert!(list(missing.to_str().unwrap()).is_err());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn watcher_reports_relative_changes() {
        let dir = temp_dir("watch");
        fs::create_dir_all(dir.join("sub")).unwrap();
        let (events, mut rx) = broadcast::channel(16);
        let watcher = Watcher::start(dir.to_str().unwrap(), events).unwrap();
        // Darle un momento al sistema para que empiece a vigilar.
        tokio::time::sleep(Duration::from_millis(200)).await;
        fs::write(dir.join("sub").join("nueva.md"), "hola").unwrap();
        fs::create_dir_all(dir.join(".obsidian")).unwrap();
        fs::write(dir.join(".obsidian").join("workspace.json"), "{}").unwrap();

        let event = tokio::time::timeout(Duration::from_secs(5), rx.recv())
            .await
            .expect("llegó un aviso")
            .unwrap();
        let Event::NotesChanged { paths, .. } = event else {
            panic!("se esperaba NotesChanged");
        };
        assert!(paths.iter().any(|p| p == "sub/nueva.md"), "{paths:?}");
        assert!(
            paths.iter().all(|p| !p.starts_with(".obsidian")),
            "{paths:?}"
        );
        drop(watcher);
        let _ = fs::remove_dir_all(&dir);
    }
}
