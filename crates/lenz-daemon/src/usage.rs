//! Uso de tokens de los agentes, leído de sus registros locales (sin red ni credenciales).
//!
//! - **Claude Code** guarda cada conversación en `~/.claude/projects/<proyecto>/<sesión>.jsonl`
//!   (o en `$CLAUDE_CONFIG_DIR/projects`). Se leen todas las cuentas del equipo (ver
//!   `claude_accounts`) y cada grupo dice de cuál sale. Cada respuesta trae `message.model`, `message.usage`
//!   y `timestamp`. Una respuesta con varios bloques se repite en varias líneas con el mismo
//!   `message.id`: se cuenta una sola vez. Los bloques `tool_use` de cada línea dicen qué
//!   herramientas usó.
//! - **Codex** guarda cada sesión en `~/.codex/sessions/AAAA/MM/DD/rollout-*.jsonl`
//!   (o en `$CODEX_HOME/sessions`). El modelo llega en las líneas `turn_context` y el uso en los
//!   eventos `token_count` (`last_token_usage`). `input_tokens` incluye la caché leída.
//!
//! Los archivos se leen de forma incremental: se recuerda hasta qué byte se leyó cada uno.

use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::{self, File},
    io::{BufRead, BufReader, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use lenz_protocol::UsageBucket;
use serde_json::Value;

const HOUR_MS: i64 = 60 * 60 * 1000;
/// No se guarda en memoria nada más viejo que esto.
const KEEP_MS: i64 = 48 * HOUR_MS;
/// Profundidad máxima al buscar `.jsonl` (subagentes de Claude, carpetas por fecha de Codex).
const MAX_DEPTH: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Provider {
    Claude,
    Codex,
}

impl Provider {
    fn id(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }

    /// Carpetas donde el agente guarda sus registros, con la cuenta de cada una (solo Claude).
    fn logs_dirs(self) -> Vec<(PathBuf, Option<String>)> {
        match self {
            Self::Claude => crate::claude_accounts::discover()
                .into_iter()
                .map(|a| (a.projects_dir(), Some(a.id)))
                .filter(|(dir, _)| dir.is_dir())
                .collect(),
            Self::Codex => std::env::var_os("CODEX_HOME")
                .map(PathBuf::from)
                .or_else(|| dirs::home_dir().map(|h| h.join(".codex")))
                .map(|d| d.join("sessions"))
                .filter(|d| d.is_dir())
                .map(|d| (d, None))
                .into_iter()
                .collect(),
        }
    }
}

const PROVIDERS: [Provider; 2] = [Provider::Claude, Provider::Codex];

#[derive(Debug, Clone)]
struct Entry {
    ts_ms: i64,
    /// Identifica la respuesta para no contarla dos veces.
    key: String,
    model: String,
    /// Conversación de Claude Code (`sessionId`); con ella la UI suma el uso por terminal.
    conversation: Option<String>,
    /// Herramientas llamadas en esta línea (cada bloque `tool_use` va en una sola línea).
    tools: Vec<String>,
    input: u64,
    output: u64,
    cache_write: u64,
    cache_read: u64,
}

struct FileCache {
    provider: Provider,
    /// Cuenta de Claude Code dueña del archivo.
    account: Option<String>,
    /// Bytes ya leídos (siempre al final de una línea completa).
    offset: u64,
    entries: Vec<Entry>,
    /// Último modelo visto en el archivo (Codex lo dice aparte del uso).
    model: Option<String>,
}

impl FileCache {
    fn new(provider: Provider, account: Option<String>) -> Self {
        Self {
            provider,
            account,
            offset: 0,
            entries: Vec::new(),
            model: None,
        }
    }
}

#[derive(Default)]
pub struct UsageReader {
    files: Mutex<HashMap<PathBuf, FileCache>>,
}

impl UsageReader {
    /// Uso agrupado por hora, agente, modelo y conversación desde `since_ms`.
    pub fn report(&self, since_ms: i64) -> Vec<UsageBucket> {
        let now = now_ms();
        let since_ms = since_ms.max(now - KEEP_MS);
        let mut files = self.files.lock().unwrap();

        let mut found = Vec::new();
        for provider in PROVIDERS {
            for (root, account) in provider.logs_dirs() {
                let mut paths = Vec::new();
                collect_jsonl(&root, 0, since_ms, &mut paths);
                found.extend(paths.into_iter().map(|p| (p, provider, account.clone())));
            }
        }
        for (path, provider, account) in &found {
            let cache = files
                .entry(path.clone())
                .or_insert_with(|| FileCache::new(*provider, account.clone()));
            if let Err(e) = read_new_lines(path, cache) {
                tracing::debug!(path = %path.display(), error = %e, "no se pudo leer el registro");
            }
            cache.entries.retain(|e| e.ts_ms >= now - KEEP_MS);
        }
        // Se olvidan los archivos que ya no tienen uso reciente ni aparecen en la búsqueda.
        files.retain(|path, c| !c.entries.is_empty() || found.iter().any(|(p, _, _)| p == path));
        drop(files);
        self.aggregate(since_ms)
    }

    /// Agrupa lo ya leído por hora, agente, modelo y conversación desde `since_ms`.
    fn aggregate(&self, since_ms: i64) -> Vec<UsageBucket> {
        let files = self.files.lock().unwrap();
        let mut seen = HashSet::new();
        type Key = (i64, &'static str, Option<String>, String, Option<String>);
        let mut buckets: BTreeMap<Key, UsageBucket> = BTreeMap::new();
        for cache in files.values() {
            let provider = cache.provider.id();
            for entry in &cache.entries {
                if entry.ts_ms < since_ms {
                    continue;
                }
                // Las otras líneas de una respuesta ya contada solo suman sus herramientas.
                let first = seen.insert(entry.key.as_str());
                if !first && entry.tools.is_empty() {
                    continue;
                }
                let hour_ms = entry.ts_ms - entry.ts_ms.rem_euclid(HOUR_MS);
                let bucket = buckets
                    .entry((
                        hour_ms,
                        provider,
                        cache.account.clone(),
                        entry.model.clone(),
                        entry.conversation.clone(),
                    ))
                    .or_insert_with(|| UsageBucket {
                        provider: provider.into(),
                        account: cache.account.clone(),
                        model: entry.model.clone(),
                        hour_ms,
                        last_ms: 0,
                        conversation: entry.conversation.clone(),
                        responses: 0,
                        tools: BTreeMap::new(),
                        input: 0,
                        output: 0,
                        cache_write: 0,
                        cache_read: 0,
                    });
                for tool in &entry.tools {
                    *bucket.tools.entry(tool.clone()).or_default() += 1;
                }
                if !first {
                    continue;
                }
                bucket.last_ms = bucket.last_ms.max(entry.ts_ms);
                bucket.responses += 1;
                bucket.input += entry.input;
                bucket.output += entry.output;
                bucket.cache_write += entry.cache_write;
                bucket.cache_read += entry.cache_read;
            }
        }
        buckets.into_values().collect()
    }
}

/// `.jsonl` modificados desde `since_ms` (los más viejos no pueden tener uso reciente).
fn collect_jsonl(dir: &Path, depth: usize, since_ms: i64, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() {
            if depth < MAX_DEPTH {
                collect_jsonl(&path, depth + 1, since_ms, out);
            }
        } else if path.extension().is_some_and(|e| e == "jsonl") {
            let modified = meta.modified().map(to_ms).unwrap_or(0);
            if modified >= since_ms {
                out.push(path);
            }
        }
    }
}

fn read_new_lines(path: &Path, cache: &mut FileCache) -> std::io::Result<()> {
    let mut file = File::open(path)?;
    let len = file.metadata()?.len();
    if len < cache.offset {
        // El archivo se reescribió: empezar de nuevo.
        *cache = FileCache::new(cache.provider, cache.account.take());
    }
    if len == cache.offset {
        return Ok(());
    }
    file.seek(SeekFrom::Start(cache.offset))?;
    let key_prefix = path.to_string_lossy().into_owned();
    let mut reader = BufReader::new(file);
    let mut line = String::new();
    loop {
        line.clear();
        let read = reader.read_line(&mut line)?;
        // Una línea sin `\n` todavía se está escribiendo: se lee la próxima vez.
        if read == 0 || !line.ends_with('\n') {
            break;
        }
        cache.offset += read as u64;
        let entry = match cache.provider {
            Provider::Claude => parse_claude(&line),
            Provider::Codex => parse_codex(&line, &key_prefix, &mut cache.model),
        };
        if let Some(entry) = entry {
            cache.entries.push(entry);
        }
    }
    Ok(())
}

fn parse_claude(line: &str) -> Option<Entry> {
    // Filtro barato antes de parsear JSON: la mayoría de las líneas no traen uso.
    if !line.contains("\"usage\"") || !line.contains("\"assistant\"") {
        return None;
    }
    let v: Value = serde_json::from_str(line).ok()?;
    if v.get("type")?.as_str()? != "assistant" {
        return None;
    }
    let message = v.get("message")?;
    let model = message.get("model")?.as_str()?;
    if model.starts_with('<') {
        return None; // `<synthetic>`: respuestas que no gastan tokens.
    }
    let usage = message.get("usage")?;
    let n = |key: &str| usage.get(key).and_then(Value::as_u64).unwrap_or(0);
    let id = message.get("id").and_then(Value::as_str).unwrap_or("");
    let request = v.get("requestId").and_then(Value::as_str).unwrap_or("");
    Some(Entry {
        ts_ms: parse_rfc3339_ms(v.get("timestamp")?.as_str()?)?,
        key: format!("claude:{id}:{request}"),
        model: model.to_string(),
        conversation: v
            .get("sessionId")
            .and_then(Value::as_str)
            .map(str::to_string),
        tools: message
            .get("content")
            .and_then(Value::as_array)
            .map(|blocks| {
                blocks
                    .iter()
                    .filter(|b| b.get("type").and_then(Value::as_str) == Some("tool_use"))
                    .filter_map(|b| b.get("name").and_then(Value::as_str))
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default(),
        input: n("input_tokens"),
        output: n("output_tokens"),
        cache_write: n("cache_creation_input_tokens"),
        cache_read: n("cache_read_input_tokens"),
    })
}

fn parse_codex(line: &str, file_key: &str, model: &mut Option<String>) -> Option<Entry> {
    if !line.contains("\"turn_context\"") && !line.contains("\"token_count\"") {
        return None;
    }
    let v: Value = serde_json::from_str(line).ok()?;
    let payload = v.get("payload")?;
    if v.get("type")?.as_str()? == "turn_context" {
        if let Some(m) = payload.get("model").and_then(Value::as_str) {
            *model = Some(m.to_string());
        }
        return None;
    }
    if payload.get("type")?.as_str()? != "token_count" {
        return None;
    }
    let info = payload.get("info")?;
    let last = info.get("last_token_usage")?;
    let n = |u: &Value, key: &str| u.get(key).and_then(Value::as_u64).unwrap_or(0);
    // El total acumulado solo crece: si se repite, es el mismo evento emitido dos veces.
    let total = info
        .get("total_token_usage")
        .map(|t| n(t, "total_tokens"))
        .unwrap_or(0);
    let input = n(last, "input_tokens");
    let cached = n(last, "cached_input_tokens");
    Some(Entry {
        ts_ms: parse_rfc3339_ms(v.get("timestamp")?.as_str()?)?,
        key: format!("codex:{file_key}:{total}"),
        model: model.clone().unwrap_or_else(|| "codex".into()),
        conversation: None,
        tools: Vec::new(),
        input: input.saturating_sub(cached),
        output: n(last, "output_tokens"),
        cache_write: 0,
        cache_read: cached,
    })
}

fn to_ms(t: SystemTime) -> i64 {
    t.duration_since(UNIX_EPOCH)
        .unwrap_or(Duration::ZERO)
        .as_millis() as i64
}

fn now_ms() -> i64 {
    to_ms(SystemTime::now())
}

/// `2026-11-14T15:02:53.066Z` → milisegundos desde 1970 (UTC, que es lo que escriben los agentes).
pub(crate) fn parse_rfc3339_ms(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if b.len() < 20 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' {
        return None;
    }
    let num = |r: std::ops::Range<usize>| s.get(r)?.parse::<i64>().ok();
    let (y, mo, d) = (num(0..4)?, num(5..7)?, num(8..10)?);
    let (h, mi, sec) = (num(11..13)?, num(14..16)?, num(17..19)?);
    let mut ms = 0;
    if b.get(19) == Some(&b'.') {
        let frac: String = s[20..].chars().take_while(char::is_ascii_digit).collect();
        let padded = format!("{frac:0<3}");
        ms = padded.get(0..3)?.parse::<i64>().ok()?;
    }
    if !s.ends_with('Z') {
        return None;
    }
    // Días desde 1970-01-01 (algoritmo de Howard Hinnant).
    let y = if mo <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (mo + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(((days * 24 + h) * 60 + mi) * 60_000 + sec * 1000 + ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(name: &str, content: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lenz-usage-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join(name);
        fs::write(&file, content).unwrap();
        file
    }

    #[test]
    fn parses_timestamps() {
        assert_eq!(parse_rfc3339_ms("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(
            parse_rfc3339_ms("2026-11-14T15:02:53.066Z"),
            Some(1_794_668_573_066)
        );
        assert_eq!(parse_rfc3339_ms("ayer"), None);
    }

    #[test]
    fn reads_claude_usage_and_skips_duplicates() {
        let line = |ts: &str, id: &str| {
            format!(
                r#"{{"type":"assistant","sessionId":"conv-1","timestamp":"{ts}","requestId":"r-{id}","message":{{"id":"{id}","model":"claude-opus-5-5","usage":{{"input_tokens":10,"output_tokens":5,"cache_creation_input_tokens":100,"cache_read_input_tokens":1000}}}}}}"#
            )
        };
        let content = [
            line("2026-11-14T15:00:00.000Z", "a"),
            line("2026-11-14T15:00:01.000Z", "a"), // mismo mensaje, otro bloque
            line("2026-11-14T16:10:00.000Z", "b"),
            r#"{"type":"user","message":{"content":"hola"}}"#.to_string(),
        ]
        .join("\n")
            + "\n";
        let file = temp_file("claude.jsonl", &content);

        let mut cache = FileCache::new(Provider::Claude, None);
        read_new_lines(&file, &mut cache).unwrap();
        assert_eq!(cache.entries.len(), 3);
        let unique: HashSet<_> = cache.entries.iter().map(|e| e.key.clone()).collect();
        assert_eq!(unique.len(), 2);
        assert_eq!(cache.entries[0].cache_read, 1000);
        assert_eq!(cache.entries[0].conversation.as_deref(), Some("conv-1"));

        // Lectura incremental: no vuelve a leer lo ya leído.
        read_new_lines(&file, &mut cache).unwrap();
        assert_eq!(cache.entries.len(), 3);
        let _ = fs::remove_file(&file);
    }

    #[test]
    fn counts_tools_even_on_repeated_lines() {
        let line = |content: &str| {
            format!(
                r#"{{"type":"assistant","sessionId":"c","timestamp":"2026-11-14T15:00:00.000Z","requestId":"r","message":{{"id":"m","model":"claude-opus-5-5","content":{content},"usage":{{"input_tokens":10,"output_tokens":5}}}}}}"#
            )
        };
        let entries = [
            line(r#"[{"type":"text","text":"hola"}]"#),
            line(r#"[{"type":"tool_use","name":"Bash","input":{}}]"#),
            line(r#"[{"type":"tool_use","name":"Edit","input":{}},{"type":"tool_use","name":"Bash","input":{}}]"#),
        ]
        .map(|l| parse_claude(&l).unwrap());
        assert_eq!(entries[2].tools, ["Edit", "Bash"]);

        let reader = UsageReader::default();
        let mut cache = FileCache::new(Provider::Claude, None);
        cache.entries = entries.to_vec();
        reader
            .files
            .lock()
            .unwrap()
            .insert(PathBuf::from("no-existe.jsonl"), cache);
        let since = parse_rfc3339_ms("2026-11-14T00:00:00.000Z").unwrap();
        let buckets = reader.aggregate(since);
        assert_eq!(buckets.len(), 1);
        let b = &buckets[0];
        assert_eq!((b.responses, b.input), (1, 10));
        assert_eq!(b.tools.get("Bash"), Some(&2));
        assert_eq!(b.tools.get("Edit"), Some(&1));
    }

    #[test]
    fn reads_codex_usage_with_model() {
        let token = |ts: &str, total: u64| {
            format!(
                r#"{{"timestamp":"{ts}","type":"event_msg","payload":{{"type":"token_count","info":{{"total_token_usage":{{"total_tokens":{total}}},"last_token_usage":{{"input_tokens":1000,"cached_input_tokens":800,"output_tokens":50}}}}}}}}"#
            )
        };
        let content = [
            r#"{"timestamp":"2026-11-14T15:00:00.000Z","type":"turn_context","payload":{"model":"gpt-5-codex"}}"#.to_string(),
            token("2026-11-14T15:00:05.000Z", 1050),
            token("2026-11-14T15:00:05.100Z", 1050), // repetido
            r#"{"timestamp":"2026-11-14T15:00:06.000Z","type":"event_msg","payload":{"type":"token_count","info":null}}"#.to_string(),
        ]
        .join("\n")
            + "\n";
        let file = temp_file("rollout.jsonl", &content);

        let mut cache = FileCache::new(Provider::Codex, None);
        read_new_lines(&file, &mut cache).unwrap();
        assert_eq!(cache.entries.len(), 2);
        let entry = &cache.entries[0];
        assert_eq!(entry.model, "gpt-5-codex");
        assert_eq!(
            (entry.input, entry.cache_read, entry.output),
            (200, 800, 50)
        );
        assert_eq!(cache.entries[0].key, cache.entries[1].key);
        let _ = fs::remove_file(&file);
    }
}
