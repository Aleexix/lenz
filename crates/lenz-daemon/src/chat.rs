//! Vista Chat: las conversaciones de Claude Code leídas de sus archivos (ADR 0013).
//!
//! Claude Code guarda cada conversación en `<cuenta>/projects/<carpeta>/<id>.jsonl`, donde
//! `<carpeta>` es la ruta donde se inició con todo lo que no es letra o número cambiado por `-`
//! (`C:\PROJECTS\lenz` → `C--PROJECTS-lenz`). Cada línea es un JSON; la mayoría son internas
//! (pedidos a la API, adjuntos, modos). De aquí salen solo los mensajes: lo que escribió el
//! usuario, el texto y las herramientas del agente, y sus resultados.
//!
//! Se lee por posición (`from`): la primera vez desde 0 (y se devuelven los últimos mensajes);
//! después, solo las líneas nuevas. Así la UI sigue una conversación en vivo preguntando cada
//! poco sin volver a leer un archivo de varios MB.

use std::{
    fs,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use lenz_protocol::{ChatBlock, ChatChunk, ChatConversation, ChatEntry, ChatHit, ChatRole};
use serde_json::Value;

use crate::claude_accounts;

/// Conversaciones como mucho en la lista de un proyecto (las más recientes).
const MAX_CONVERSATIONS: usize = 200;
/// Texto como mucho por bloque de herramienta (entrada o resultado): son para echar un vistazo.
const MAX_TOOL_CHARS: usize = 6_000;
/// Texto como mucho por mensaje (una respuesta muy larga se corta).
const MAX_TEXT_CHARS: usize = 60_000;
/// Del principio y del final del archivo se buscan el título y el primer mensaje.
const PEEK_BYTES: u64 = 256 * 1024;

/// Nombre de la carpeta en la que Claude Code guarda las conversaciones iniciadas en `cwd`.
pub fn project_dir_name(cwd: &str) -> String {
    cwd.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

/// Las conversaciones de Claude Code iniciadas en `cwd`, de todas las cuentas, la más reciente
/// primero.
pub fn list(cwd: &str) -> Vec<ChatConversation> {
    let wanted = project_dir_name(cwd);
    let mut out = Vec::new();
    for account in claude_accounts::discover() {
        let Ok(dirs) = fs::read_dir(account.projects_dir()) else {
            continue;
        };
        for dir in dirs.flatten() {
            // Windows y macOS no distinguen mayúsculas: `c--x` y `C--x` son la misma carpeta.
            let name = dir.file_name();
            if !name.to_string_lossy().eq_ignore_ascii_case(&wanted) {
                continue;
            }
            let Ok(files) = fs::read_dir(dir.path()) else {
                continue;
            };
            for file in files.flatten() {
                let path = file.path();
                if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
                    continue;
                }
                if let Some(conversation) = summarize(&path, &account.dir) {
                    out.push(conversation);
                }
            }
        }
    }
    out.sort_by_key(|c| std::cmp::Reverse(c.modified_ms));
    out.truncate(MAX_CONVERSATIONS);
    out
}

/// Id, título y fecha de una conversación. `None` si no tiene ningún mensaje del usuario.
fn summarize(path: &Path, account: &Path) -> Option<ChatConversation> {
    let id = path.file_stem()?.to_string_lossy().into_owned();
    let meta = fs::metadata(path).ok()?;
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as i64);
    let size = meta.len();
    let head = read_range(path, 0, PEEK_BYTES.min(size)).unwrap_or_default();
    let tail = if size > PEEK_BYTES {
        read_range(path, size - PEEK_BYTES, size).unwrap_or_default()
    } else {
        String::new()
    };
    let mut custom = None;
    let mut ai = None;
    let mut first_prompt = None;
    let mut preview = None;
    for line in head.lines().chain(tail.lines()) {
        let Ok(value) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let text = |field: &str| value.get(field).and_then(Value::as_str).map(str::to_owned);
        match value.get("type").and_then(Value::as_str) {
            Some("custom-title") => custom = text("customTitle").or(custom),
            Some("ai-title") => ai = text("aiTitle").or(ai),
            Some("user") if first_prompt.is_none() => {
                first_prompt = prompt_text(&value);
            }
            Some("assistant") => preview = reply_text(&value).or(preview),
            _ => {}
        }
    }
    let title = custom.or(ai).or_else(|| first_prompt.clone())?;
    Some(ChatConversation {
        id,
        title: one_line(&title, 120),
        account: account.to_string_lossy().into_owned(),
        modified_ms,
        size,
        preview: preview.map(|p| one_line(&p, 160)),
    })
}

/// El texto de una respuesta de Claude (sin herramientas ni razonamiento), si tiene.
fn reply_text(value: &Value) -> Option<String> {
    if value.get("isSidechain").and_then(Value::as_bool) == Some(true) {
        return None;
    }
    let Value::Array(blocks) = value.get("message")?.get("content")? else {
        return None;
    };
    let text: Vec<&str> = blocks
        .iter()
        .filter(|b| b.get("type").and_then(Value::as_str) == Some("text"))
        .filter_map(|b| b.get("text").and_then(Value::as_str))
        .filter(|t| !t.trim().is_empty())
        .collect();
    (!text.is_empty()).then(|| text.join(" "))
}

/// El texto de un mensaje escrito por el usuario (no las notas del sistema ni los resultados de
/// herramientas). `None` si la línea no es eso.
fn prompt_text(value: &Value) -> Option<String> {
    if value.get("isMeta").and_then(Value::as_bool) == Some(true)
        || value.get("isSidechain").and_then(Value::as_bool) == Some(true)
    {
        return None;
    }
    match value.get("message")?.get("content")? {
        Value::String(s) => Some(s.clone()),
        Value::Array(blocks) => {
            let text: Vec<&str> = blocks
                .iter()
                .filter(|b| b.get("type").and_then(Value::as_str) == Some("text"))
                .filter_map(|b| b.get("text").and_then(Value::as_str))
                .collect();
            (!text.is_empty()).then(|| text.join("\n"))
        }
        _ => None,
    }
    .filter(|t| !t.trim().is_empty())
}

/// Lee los mensajes de la conversación `id` desde la posición `from` (en bytes). Solo cuenta
/// hasta la última línea completa: la que Claude está escribiendo se lee la próxima vez. De lo
/// leído se devuelven los últimos `max_entries` mensajes (`truncated` si quedaron afuera otros).
pub fn read(id: &str, from: u64, max_entries: usize) -> anyhow::Result<ChatChunk> {
    let path = find(id).ok_or_else(|| anyhow::anyhow!("no se encontró la conversación {id}"))?;
    let size = fs::metadata(&path)?.len();
    // El archivo se achicó (no debería): se empieza de nuevo.
    let from = if from > size { 0 } else { from };
    let mut bytes = Vec::new();
    let mut file = fs::File::open(&path)?;
    file.seek(SeekFrom::Start(from))?;
    file.take(size - from).read_to_end(&mut bytes)?;
    let complete = bytes.iter().rposition(|&b| b == b'\n').map_or(0, |i| i + 1);
    let text = String::from_utf8_lossy(&bytes[..complete]);
    let mut entries = Vec::new();
    let (mut model, mut git_branch, mut context_tokens) = (None, None, None);
    for line in text.lines() {
        let Ok(value) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        if let Some(branch) = value.get("gitBranch").and_then(Value::as_str) {
            if !branch.is_empty() {
                git_branch = Some(branch.to_owned());
            }
        }
        if value.get("type").and_then(Value::as_str) == Some("assistant")
            && value.get("isSidechain").and_then(Value::as_bool) != Some(true)
        {
            let message = value.get("message");
            if let Some(m) = message.and_then(|m| m.get("model")).and_then(Value::as_str) {
                // `<synthetic>`: mensajes que arma Claude Code (errores, avisos), no un modelo.
                if !m.starts_with('<') {
                    model = Some(m.to_owned());
                }
            }
            if let Some(usage) = message.and_then(|m| m.get("usage")) {
                let n = |k: &str| usage.get(k).and_then(Value::as_u64).unwrap_or(0);
                let total = n("input_tokens")
                    + n("cache_read_input_tokens")
                    + n("cache_creation_input_tokens");
                if total > 0 {
                    context_tokens = Some(total);
                }
            }
        }
        if let Some(entry) = parse_value(&value) {
            entries.push(entry);
        }
    }
    let truncated = entries.len() > max_entries;
    if truncated {
        entries.drain(..entries.len() - max_entries);
    }
    Ok(ChatChunk {
        entries,
        offset: from + complete as u64,
        truncated,
        model,
        git_branch,
        context_tokens,
    })
}

/// Conversaciones de las que se devuelven resultados como mucho.
const MAX_HITS: usize = 50;

/// Las conversaciones de `cwd` donde aparece `query` (sin distinguir mayúsculas) en un mensaje
/// del usuario o una respuesta de Claude, con el pedazo donde aparece.
pub fn search(cwd: &str, query: &str) -> Vec<ChatHit> {
    let needle = query.trim().to_lowercase();
    if needle.chars().count() < 2 {
        return Vec::new();
    }
    let mut hits = Vec::new();
    for conversation in list(cwd) {
        let Some(path) = find(&conversation.id) else {
            continue;
        };
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        // Primero, de un vistazo: la mayoría de los archivos no lo tienen.
        if !text.to_lowercase().contains(&needle) {
            continue;
        }
        if let Some(snippet) = text.lines().find_map(|line| line_hit(line, &needle)) {
            hits.push(ChatHit {
                id: conversation.id,
                snippet,
            });
            if hits.len() >= MAX_HITS {
                break;
            }
        }
    }
    hits
}

/// El pedazo de un mensaje visible de la línea donde aparece `needle`, si aparece.
fn line_hit(line: &str, needle: &str) -> Option<String> {
    let value = serde_json::from_str::<Value>(line).ok()?;
    let text = match value.get("type")?.as_str()? {
        "user" => prompt_text(&value)?,
        "assistant" => reply_text(&value)?,
        _ => return None,
    };
    let flat = one_line(&text, usize::MAX);
    let lower = flat.to_lowercase();
    let at = lower.find(needle)?;
    // Posición en caracteres (la minúscula puede cambiar el largo en bytes).
    let start_char = lower[..at].chars().count();
    let from = start_char.saturating_sub(40);
    let chars: Vec<char> = flat.chars().collect();
    let to = (start_char + needle.chars().count() + 80).min(chars.len());
    let mut snippet: String = chars[from.min(chars.len())..to].iter().collect();
    if from > 0 {
        snippet.insert(0, '…');
    }
    if to < chars.len() {
        snippet.push('…');
    }
    Some(snippet)
}

/// El archivo de la conversación, en la carpeta de proyectos de cualquier cuenta.
fn find(id: &str) -> Option<PathBuf> {
    // Un id de Claude es un UUID: nada de separadores ni `..`.
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    let file = format!("{id}.jsonl");
    claude_accounts::discover().into_iter().find_map(|account| {
        fs::read_dir(account.projects_dir())
            .ok()?
            .flatten()
            .map(|dir| dir.path().join(&file))
            .find(|path| path.is_file())
    })
}

#[cfg(test)]
fn parse_line(line: &str) -> Option<ChatEntry> {
    parse_value(&serde_json::from_str::<Value>(line).ok()?)
}

/// Un mensaje de la conversación, o `None` si la línea es interna.
fn parse_value(value: &Value) -> Option<ChatEntry> {
    let role = match value.get("type")?.as_str()? {
        "user" => ChatRole::User,
        "assistant" => ChatRole::Assistant,
        _ => return None,
    };
    if value.get("isSidechain").and_then(Value::as_bool) == Some(true)
        || value.get("isMeta").and_then(Value::as_bool) == Some(true)
    {
        return None;
    }
    let content = value.get("message")?.get("content")?;
    let blocks: Vec<ChatBlock> = match content {
        Value::String(s) => vec![ChatBlock::Text {
            text: clip(s, MAX_TEXT_CHARS),
        }],
        Value::Array(list) => list.iter().filter_map(parse_block).collect(),
        _ => return None,
    };
    if blocks.is_empty() {
        return None;
    }
    Some(ChatEntry {
        uuid: str_field(value, "uuid"),
        message_id: value
            .get("message")
            .and_then(|m| m.get("id"))
            .and_then(Value::as_str)
            .map(str::to_owned),
        role,
        time: value
            .get("timestamp")
            .and_then(Value::as_str)
            .map(str::to_owned),
        blocks,
    })
}

fn parse_block(block: &Value) -> Option<ChatBlock> {
    match block.get("type")?.as_str()? {
        "text" => {
            let text = block.get("text")?.as_str()?;
            (!text.trim().is_empty()).then(|| ChatBlock::Text {
                text: clip(text, MAX_TEXT_CHARS),
            })
        }
        // El razonamiento suele venir vacío (solo la firma): entonces no se muestra.
        "thinking" => {
            let text = block.get("thinking")?.as_str()?;
            (!text.trim().is_empty()).then(|| ChatBlock::Thinking {
                text: clip(text, MAX_TEXT_CHARS),
            })
        }
        "tool_use" => Some(ChatBlock::ToolUse {
            id: str_field(block, "id"),
            name: str_field(block, "name"),
            input: block
                .get("input")
                .map(|i| clip(&i.to_string(), MAX_TOOL_CHARS))
                .unwrap_or_default(),
        }),
        "tool_result" => Some(ChatBlock::ToolResult {
            tool_use_id: str_field(block, "tool_use_id"),
            text: clip(&result_text(block.get("content")), MAX_TOOL_CHARS),
            is_error: block.get("is_error").and_then(Value::as_bool) == Some(true),
        }),
        "image" => Some(ChatBlock::Image),
        _ => None,
    }
}

/// El texto del resultado de una herramienta: un string o una lista de bloques de texto.
fn result_text(content: Option<&Value>) -> String {
    match content {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(list)) => list
            .iter()
            .filter_map(|b| b.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

fn str_field(value: &Value, field: &str) -> String {
    value
        .get(field)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

/// Hasta `max` caracteres (sin cortar uno a la mitad), con `…` si se cortó.
fn clip(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((i, _)) => format!("{}…", &text[..i]),
        None => text.to_owned(),
    }
}

fn one_line(text: &str, max: usize) -> String {
    clip(&text.split_whitespace().collect::<Vec<_>>().join(" "), max)
}

fn read_range(path: &Path, start: u64, end: u64) -> std::io::Result<String> {
    let mut file = fs::File::open(path)?;
    file.seek(SeekFrom::Start(start))?;
    let mut bytes = Vec::new();
    file.take(end.saturating_sub(start))
        .read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_project_folder_like_claude_code() {
        assert_eq!(project_dir_name(r"C:\PROJECTS\lenz"), "C--PROJECTS-lenz");
        assert_eq!(
            project_dir_name(r"C:\PROJECTS\Auth - Bancolombia"),
            "C--PROJECTS-Auth---Bancolombia"
        );
        assert_eq!(project_dir_name("/Users/ana/my.app"), "-Users-ana-my-app");
    }

    #[test]
    fn keeps_only_the_messages() {
        let typed = r#"{"type":"user","uuid":"u1","timestamp":"2026-12-23T10:00:00Z","message":{"role":"user","content":"hola"}}"#;
        let meta = r#"{"type":"user","isMeta":true,"message":{"role":"user","content":"nota"}}"#;
        let side = r#"{"type":"assistant","isSidechain":true,"message":{"content":[{"type":"text","text":"x"}]}}"#;
        let internal = r#"{"type":"api-request","id":"x"}"#;
        let answer = r#"{"type":"assistant","uuid":"a1","message":{"id":"m1","content":[{"type":"thinking","thinking":""},{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}]}}"#;
        let result = r#"{"type":"user","uuid":"u2","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":[{"type":"text","text":"a.txt"}]}]}}"#;
        let entries: Vec<ChatEntry> = [typed, meta, side, internal, answer, result, "no json"]
            .into_iter()
            .filter_map(parse_line)
            .collect();
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0].role, ChatRole::User);
        assert_eq!(
            entries[0].blocks,
            vec![ChatBlock::Text {
                text: "hola".into()
            }]
        );
        assert_eq!(entries[1].message_id.as_deref(), Some("m1"));
        assert_eq!(
            entries[1].blocks,
            vec![ChatBlock::ToolUse {
                id: "t1".into(),
                name: "Bash".into(),
                input: r#"{"command":"ls"}"#.into()
            }]
        );
        assert_eq!(
            entries[2].blocks,
            vec![ChatBlock::ToolResult {
                tool_use_id: "t1".into(),
                text: "a.txt".into(),
                is_error: false
            }]
        );
    }

    #[test]
    fn finds_text_inside_messages() {
        let line = r#"{"type":"user","message":{"content":"Arregla el Botón de enviar del chat"}}"#;
        assert_eq!(
            line_hit(line, "botón").as_deref(),
            Some("Arregla el Botón de enviar del chat")
        );
        assert_eq!(line_hit(line, "nada"), None);
        let tool =
            r#"{"type":"assistant","message":{"content":[{"type":"tool_use","name":"botón"}]}}"#;
        assert_eq!(line_hit(tool, "botón"), None);
    }

    #[test]
    fn clips_without_breaking_characters() {
        assert_eq!(clip("canción", 4), "canc…");
        assert_eq!(clip("hola", 10), "hola");
    }

    #[test]
    fn titles_and_reads_from_an_offset() {
        let dir = std::env::temp_dir().join(format!("lenz-chat-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("abc.jsonl");
        let first = "{\"type\":\"user\",\"message\":{\"content\":\"primer   mensaje\"}}\n";
        fs::write(&path, first).unwrap();
        let summary = summarize(&path, &dir).unwrap();
        assert_eq!(summary.title, "primer mensaje");
        fs::write(
            &path,
            format!("{first}{{\"type\":\"ai-title\",\"aiTitle\":\"Título\"}}\n"),
        )
        .unwrap();
        assert_eq!(summarize(&path, &dir).unwrap().title, "Título");
        assert_eq!(summarize(&path, &dir).unwrap().preview, None);
        let reply = r#"{"type":"assistant","message":{"content":[{"type":"text","text":"Listo,\n  ya está"},{"type":"tool_use","id":"t","name":"Bash","input":{}}]}}"#;
        fs::write(&path, format!("{first}{reply}\n")).unwrap();
        assert_eq!(
            summarize(&path, &dir).unwrap().preview.as_deref(),
            Some("Listo, ya está")
        );
        fs::remove_dir_all(&dir).unwrap();
    }
}

/// Prueba a mano contra una conversación real: `LENZ_CHAT_SAMPLE=<ruta> cargo test … -- --ignored`.
#[cfg(test)]
mod real_sample {
    use super::*;

    #[test]
    #[ignore = "necesita LENZ_CHAT_SAMPLE"]
    fn reads_a_real_conversation() {
        let path = PathBuf::from(std::env::var("LENZ_CHAT_SAMPLE").unwrap());
        let started = std::time::Instant::now();
        let text = fs::read_to_string(&path).unwrap();
        let entries: Vec<ChatEntry> = text.lines().filter_map(parse_line).collect();
        let summary = summarize(&path, path.parent().unwrap()).unwrap();
        let tools = entries
            .iter()
            .flat_map(|e| &e.blocks)
            .filter(|b| matches!(b, ChatBlock::ToolUse { .. }))
            .count();
        let users = entries
            .iter()
            .filter(|e| {
                e.role == ChatRole::User
                    && e.blocks.iter().any(|b| matches!(b, ChatBlock::Text { .. }))
            })
            .count();
        eprintln!(
            "título={:?} mensajes={} del_usuario={users} herramientas={tools} en {:?}",
            summary.title,
            entries.len(),
            started.elapsed()
        );
        assert!(users > 0 && tools > 0);
    }
}
