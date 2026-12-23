//! Gestor de sesiones: une cada PTY con su scrollback y sus suscriptores.
//!
//! Por cada sesión hay dos hilos:
//! - lectura: lee el PTY, guarda en el scrollback y publica en un `broadcast`;
//! - espera: espera a que el proceso termine, cierra el PTY y publica `Exited`.
//!
//! El scrollback son los bytes crudos (últimos 2 MB) y se reproducen al reconectar. Para tener
//! la pantalla exacta haría falta un emulador en el daemon (p. ej. `alacritty_terminal`).

use std::{
    collections::{HashMap, VecDeque},
    io::{Read, Write},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

use anyhow::{anyhow, Context};
use lenz_protocol::{
    AgentState, AgentTool, PlanChange, PlanItem, PlanStatus, SessionId, SessionInfo,
};
use portable_pty::{ChildKiller, MasterPty};
use tokio::sync::broadcast;

use crate::{hooks, pty};

const SCROLLBACK_BYTES: usize = 2 * 1024 * 1024;
/// Consulta de posición del cursor (DSR). ConPTY la envía al arrancar y bloquea hasta recibir respuesta.
const CURSOR_QUERY: &[u8] = b"\x1b[6n";
const CURSOR_AT_ORIGIN: &[u8] = b"\x1b[1;1R";
const BROADCAST_CAPACITY: usize = 1024;
const READ_BUFFER: usize = 64 * 1024;

#[derive(Debug, Clone)]
pub enum SessionOutput {
    Data(Arc<Vec<u8>>),
    Exited(Option<i32>),
}

struct OutputState {
    scrollback: VecDeque<u8>,
    /// Aún no llegó la primera salida (ahí viene la consulta de cursor de ConPTY).
    starting: bool,
    /// `Some(code)` cuando el proceso terminó.
    exit: Option<Option<i32>>,
}

pub struct Subscription {
    pub snapshot: Vec<u8>,
    /// Tamaño del PTY (`cols`, `rows`) al tomar el snapshot.
    pub size: (u16, u16),
    pub rx: broadcast::Receiver<SessionOutput>,
    pub exit: Option<Option<i32>>,
}

/// Largo máximo de un nombre de sesión (en caracteres).
pub const MAX_TITLE_CHARS: usize = 60;

/// Nombre sin espacios a los lados y hasta [`MAX_TITLE_CHARS`]; `None` si queda vacío.
fn clean_title(title: &str) -> Option<String> {
    let title: String = title.trim().chars().take(MAX_TITLE_CHARS).collect();
    (!title.is_empty()).then_some(title)
}

pub struct Session {
    pub id: SessionId,
    seq: u64,
    title: Mutex<String>,
    /// El usuario le puso nombre en Lenz: pesa más que el título que ponga el programa.
    renamed: AtomicBool,
    cwd: String,
    size: Mutex<(u16, u16)>,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    writer: Mutex<Option<Box<dyn Write + Send>>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    output: Mutex<OutputState>,
    tx: broadcast::Sender<SessionOutput>,
    agent_state: Mutex<(Option<AgentState>, Option<String>)>,
    /// Pid del proceso principal (la shell o el agente), para ver qué corre adentro
    /// (`agent_detect.rs`). `None` si el sistema no lo informó.
    pid: Option<u32>,
    /// Última conversación de Claude Code (no se borra al salir: sirve para reanudarla).
    conversation: Mutex<Option<String>>,
    /// Programa con que se abrió (`None`: la shell por defecto), para reabrirla.
    command: Option<Vec<String>>,
    /// Plan del agente según sus hooks (ver [`apply_plan`]).
    plan: Mutex<Vec<PlanItem>>,
    /// Herramienta en curso del agente (hook `PreToolUse`).
    tool: Mutex<Option<AgentTool>>,
}

/// Pasos como mucho por sesión: un agente que se desboca no llena la memoria ni la tarea.
const MAX_PLAN_ITEMS: usize = 200;

/// Aplica un cambio del plan. Devuelve `true` si cambió algo.
pub(crate) fn apply_plan(plan: &mut Vec<PlanItem>, change: PlanChange) -> bool {
    match change {
        PlanChange::Add { id, text } => {
            if let Some(item) = plan.iter_mut().find(|i| i.id == id) {
                if item.text == text && item.status != PlanStatus::Deleted {
                    return false;
                }
                item.text = text;
                item.status = PlanStatus::Pending;
                return true;
            }
            if plan.len() >= MAX_PLAN_ITEMS {
                return false;
            }
            plan.push(PlanItem {
                id,
                text,
                status: PlanStatus::Pending,
            });
            true
        }
        PlanChange::Update { id, status, text } => {
            let Some(item) = plan.iter_mut().find(|i| i.id == id) else {
                return false;
            };
            let before = item.clone();
            if let Some(status) = status {
                item.status = status;
            }
            if let Some(text) = text.filter(|t| !t.trim().is_empty()) {
                item.text = text;
            }
            *item != before
        }
        PlanChange::Replace { items } => {
            let mut next: Vec<PlanItem> = items.into_iter().take(MAX_PLAN_ITEMS).collect();
            // Lo que ya no viene se borra (y la UI quita su check).
            for old in plan.iter() {
                if !next.iter().any(|i| i.id == old.id) && next.len() < MAX_PLAN_ITEMS {
                    next.push(PlanItem {
                        status: PlanStatus::Deleted,
                        ..old.clone()
                    });
                }
            }
            if *plan == next {
                return false;
            }
            *plan = next;
            true
        }
    }
}

impl Session {
    pub fn info(&self) -> SessionInfo {
        let (cols, rows) = *self.size.lock().unwrap();
        let exit = self.output.lock().unwrap().exit;
        // Un solo bloqueo: dos en la misma expresión se traban (el primero sigue tomado).
        let (agent_state, agent) = self.agent_state.lock().unwrap().clone();
        SessionInfo {
            id: self.id.clone(),
            title: self.title.lock().unwrap().clone(),
            renamed: self.renamed.load(Ordering::SeqCst),
            cwd: self.cwd.clone(),
            cols,
            rows,
            exited: exit.is_some(),
            exit_code: exit.flatten(),
            agent_state,
            agent,
            conversation: self.conversation.lock().unwrap().clone(),
            command: self.command.clone(),
            dormant: false,
            plan: self.plan.lock().unwrap().clone(),
            tool: self.tool.lock().unwrap().clone(),
        }
    }

    /// Los últimos `max` bytes de la pantalla, desde el comienzo de una línea (para no empezar a
    /// mitad de una secuencia de escape). Se guardan al apagar el daemon.
    pub fn screen_tail(&self, max: usize) -> Vec<u8> {
        let out = self.output.lock().unwrap();
        let skip = out.scrollback.len().saturating_sub(max);
        let mut tail = out.scrollback.iter().skip(skip).copied();
        if skip > 0 {
            // Hasta el primer salto de línea; si no hay ninguno, todo.
            let rest: Vec<u8> = tail.collect();
            return match rest.iter().position(|&b| b == b'\n') {
                Some(at) => rest[at + 1..].to_vec(),
                None => rest,
            };
        }
        tail.by_ref().collect()
    }

    /// Pid del proceso principal de la sesión.
    pub fn pid(&self) -> Option<u32> {
        self.pid
    }

    /// Estado y agente informados (por los hooks o por `agent_detect.rs`).
    pub fn agent_state(&self) -> (Option<AgentState>, Option<String>) {
        self.agent_state.lock().unwrap().clone()
    }

    /// Guarda lo que informó el hook del agente (`conversation: None` deja la que había).
    /// Devuelve `true` si cambió algo.
    pub fn set_agent_state(
        &self,
        state: Option<AgentState>,
        agent: Option<String>,
        conversation: Option<String>,
    ) -> bool {
        let mut changed = {
            let mut current = self.agent_state.lock().unwrap();
            let next = (state, agent);
            let changed = *current != next;
            *current = next;
            changed
        };
        if let Some(conversation) = conversation {
            let mut current = self.conversation.lock().unwrap();
            if current.as_deref() != Some(conversation.as_str()) {
                *current = Some(conversation);
                changed = true;
            }
        }
        changed
    }

    /// La herramienta en curso tras un aviso del agente: la nueva si la trae; si pide permiso,
    /// sigue la que había (es para esa); si no, ninguna. Devuelve `true` si cambió.
    pub fn set_tool(&self, state: Option<AgentState>, tool: Option<AgentTool>) -> bool {
        let mut current = self.tool.lock().unwrap();
        let next = match tool {
            Some(tool) => Some(tool),
            None if state == Some(AgentState::NeedsInput) => current.clone(),
            None => None,
        };
        let changed = *current != next;
        *current = next;
        changed
    }

    /// Aplica un cambio del plan del agente. Devuelve `true` si cambió algo.
    pub fn apply_plan(&self, change: PlanChange) -> bool {
        apply_plan(&mut self.plan.lock().unwrap(), change)
    }

    /// Cambia el nombre visible. Se recortan los espacios y se limita a [`MAX_TITLE_CHARS`].
    pub fn rename(&self, title: &str) -> anyhow::Result<()> {
        let title = clean_title(title).context("el nombre no puede quedar vacío")?;
        *self.title.lock().unwrap() = title;
        self.renamed.store(true, Ordering::SeqCst);
        Ok(())
    }

    /// Foto del scrollback + receptor de lo que venga después, sin huecos entre ambos.
    pub fn subscribe(&self) -> Subscription {
        let size = *self.size.lock().unwrap();
        let out = self.output.lock().unwrap();
        Subscription {
            snapshot: out.scrollback.iter().copied().collect(),
            size,
            rx: self.tx.subscribe(),
            exit: out.exit,
        }
    }

    pub fn write(&self, bytes: &[u8]) -> anyhow::Result<()> {
        let mut writer = self.writer.lock().unwrap();
        let writer = writer
            .as_mut()
            .ok_or_else(|| anyhow!("la sesión ya terminó"))?;
        writer.write_all(bytes)?;
        writer.flush()?;
        Ok(())
    }

    pub fn resize(&self, cols: u16, rows: u16) -> anyhow::Result<()> {
        let (cols, rows) = (cols.max(2), rows.max(2));
        if let Some(master) = self.master.lock().unwrap().as_ref() {
            master.resize(pty::size(cols, rows))?;
        }
        *self.size.lock().unwrap() = (cols, rows);
        Ok(())
    }

    fn kill(&self) {
        let _ = self.killer.lock().unwrap().kill();
    }

    fn push_output(&self, data: &[u8]) {
        let mut data = data.to_vec();
        let mut out = self.output.lock().unwrap();

        // ConPTY (INHERIT_CURSOR) pregunta la posición del cursor al arrancar y no deja correr
        // el proceso hasta recibir respuesta: la contesta el daemon, así no depende de que haya
        // una UI conectada. TODO(fase 2): con el emulador, responder la posición real siempre.
        if out.starting && !data.is_empty() {
            out.starting = false;
            if cfg!(windows) && remove_first(&mut data, CURSOR_QUERY) {
                if let Some(writer) = self.writer.lock().unwrap().as_mut() {
                    let _ = writer
                        .write_all(CURSOR_AT_ORIGIN)
                        .and_then(|()| writer.flush());
                }
            }
        }

        // El scrollback se reproduce al reconectar: sin consultas de cursor, o xterm las
        // contestaría de nuevo y metería basura como entrada del shell.
        out.scrollback.extend(without(&data, CURSOR_QUERY));
        let excess = out.scrollback.len().saturating_sub(SCROLLBACK_BYTES);
        if excess > 0 {
            out.scrollback.drain(..excess);
        }
        if !data.is_empty() {
            let _ = self.tx.send(SessionOutput::Data(Arc::new(data)));
        }
    }

    fn mark_exited(&self, code: Option<i32>) {
        let mut out = self.output.lock().unwrap();
        if out.exit.is_none() {
            out.exit = Some(code);
            let _ = self.tx.send(SessionOutput::Exited(code));
        }
    }

    /// Cierra el PTY. En Windows esto es lo que hace que el hilo de lectura reciba EOF.
    fn close_pty(&self) {
        self.writer.lock().unwrap().take();
        self.master.lock().unwrap().take();
    }
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// Quita la primera aparición de `needle`. Devuelve `true` si la encontró.
fn remove_first(data: &mut Vec<u8>, needle: &[u8]) -> bool {
    match find(data, needle) {
        Some(at) => {
            data.drain(at..at + needle.len());
            true
        }
        None => false,
    }
}

/// Copia de `data` sin ninguna aparición de `needle`.
fn without(data: &[u8], needle: &[u8]) -> Vec<u8> {
    let mut rest = data;
    let mut result = Vec::with_capacity(data.len());
    while let Some(at) = find(rest, needle) {
        result.extend_from_slice(&rest[..at]);
        rest = &rest[at + needle.len()..];
    }
    result.extend_from_slice(rest);
    result
}

pub struct CreateSpec {
    pub cwd: Option<String>,
    pub command: Option<Vec<String>>,
    pub env: Vec<(String, String)>,
    pub title: Option<String>,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Default)]
pub struct SessionManager {
    sessions: Mutex<HashMap<SessionId, Arc<Session>>>,
    next_seq: AtomicU64,
}

impl SessionManager {
    pub fn create(&self, spec: CreateSpec) -> anyhow::Result<Arc<Session>> {
        let seq = self.next_seq.fetch_add(1, Ordering::SeqCst) + 1;
        let id = SessionId(format!("s{}-{seq}", std::process::id()));
        let (cols, rows) = (spec.cols.max(2), spec.rows.max(2));
        let cwd = spec
            .cwd
            .map(PathBuf::from)
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| PathBuf::from("."));

        let command = spec.command.filter(|argv| !argv.is_empty());
        let (mut cmd, program) = match &command {
            Some(argv) => (pty::command_for(argv), argv[0].clone()),
            None => pty::default_command(),
        };
        let title = spec
            .title
            .filter(|t| !t.trim().is_empty())
            .unwrap_or(program);
        cmd.cwd(&cwd);
        pty::clean_env(&mut cmd);
        // El PATH de ahora (no el de cuando arrancó el daemon): los CLIs recién instalados andan.
        // Primero, la carpeta del comando `lenz` (`lenz plan`, ver `plan_cli.rs`).
        let mut dirs = vec![crate::plan_cli::cli_dir()];
        dirs.extend(pty::search_path().iter().flat_map(std::env::split_paths));
        if let Ok(path) = std::env::join_paths(dirs) {
            cmd.env("PATH", path);
        }
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        for (key, value) in &spec.env {
            cmd.env(key, value);
        }
        cmd.env("LENZ_SESSION_ID", &id.0);
        // Los hooks de los agentes le avisan a este daemon (ver `hooks.rs`).
        cmd.env(hooks::ENDPOINT_ENV, lenz_protocol::paths::endpoint());

        let pair = pty::open(cols, rows)?;
        let mut child = pair
            .slave
            .spawn_command(cmd)
            .with_context(|| format!("no se pudo lanzar «{title}»"))?;
        drop(pair.slave);
        let pid = child.process_id();
        let mut reader = pair.master.try_clone_reader()?;
        let writer = pair.master.take_writer()?;
        let killer = child.clone_killer();
        let (tx, _) = broadcast::channel(BROADCAST_CAPACITY);

        let session = Arc::new(Session {
            id: id.clone(),
            seq,
            title: Mutex::new(title),
            renamed: AtomicBool::new(false),
            cwd: cwd.to_string_lossy().into_owned(),
            size: Mutex::new((cols, rows)),
            master: Mutex::new(Some(pair.master)),
            writer: Mutex::new(Some(writer)),
            killer: Mutex::new(killer),
            output: Mutex::new(OutputState {
                scrollback: VecDeque::new(),
                starting: true,
                exit: None,
            }),
            tx,
            agent_state: Mutex::new((None, None)),
            pid,
            conversation: Mutex::new(None),
            plan: Mutex::new(Vec::new()),
            tool: Mutex::new(None),
            command,
        });

        let reader_thread = {
            let session = session.clone();
            std::thread::Builder::new()
                .name(format!("pty-read-{id}"))
                .spawn(move || {
                    let mut buf = vec![0u8; READ_BUFFER];
                    loop {
                        match reader.read(&mut buf) {
                            Ok(0) => break,
                            Ok(n) => session.push_output(&buf[..n]),
                            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                            Err(_) => break,
                        }
                    }
                })?
        };

        {
            let session = session.clone();
            std::thread::Builder::new()
                .name(format!("pty-wait-{id}"))
                .spawn(move || {
                    let code = child.wait().ok().map(|status| status.exit_code() as i32);
                    tracing::debug!(session = %session.id, ?code, "el proceso salió");
                    // Deja que el lector vacíe la salida final antes de cerrar el PTY.
                    std::thread::sleep(Duration::from_millis(150));
                    session.close_pty();
                    tracing::debug!(session = %session.id, "pty cerrado");
                    let _ = reader_thread.join();
                    tracing::debug!(session = %session.id, "lector terminado");
                    session.mark_exited(code);
                    tracing::info!(session = %session.id, ?code, "proceso terminado");
                })?;
        }

        tracing::info!(session = %id, title = %session.info().title, cwd = %session.cwd, "sesión creada");
        self.sessions.lock().unwrap().insert(id, session.clone());
        Ok(session)
    }

    pub fn get(&self, id: &SessionId) -> Option<Arc<Session>> {
        self.sessions.lock().unwrap().get(id).cloned()
    }

    /// Sesiones en orden de creación.
    pub fn list(&self) -> Vec<Arc<Session>> {
        let mut sessions: Vec<_> = self.sessions.lock().unwrap().values().cloned().collect();
        sessions.sort_by_key(|s| s.seq);
        sessions
    }

    pub fn is_empty(&self) -> bool {
        self.sessions.lock().unwrap().is_empty()
    }

    /// Mata el proceso y elimina la sesión. Devuelve `false` si no existía.
    pub fn close(&self, id: &SessionId) -> bool {
        let session = self.sessions.lock().unwrap().remove(id);
        match session {
            Some(session) => {
                session.kill();
                tracing::info!(session = %id, "sesión cerrada");
                true
            }
            None => false,
        }
    }

    pub fn kill_all(&self) {
        for (_, session) in self.sessions.lock().unwrap().drain() {
            session.kill();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str, status: PlanStatus) -> PlanItem {
        PlanItem {
            id: id.into(),
            text: id.into(),
            status,
        }
    }

    #[test]
    fn plan_adds_updates_and_replaces() {
        let mut plan = Vec::new();
        let add = |id: &str| PlanChange::Add {
            id: id.into(),
            text: id.into(),
        };
        assert!(apply_plan(&mut plan, add("a")));
        assert!(!apply_plan(&mut plan, add("a")), "repetido no cambia nada");
        assert!(apply_plan(
            &mut plan,
            PlanChange::Update {
                id: "a".into(),
                status: Some(PlanStatus::Completed),
                text: None
            }
        ));
        assert_eq!(plan, vec![item("a", PlanStatus::Completed)]);
        assert!(!apply_plan(
            &mut plan,
            PlanChange::Update {
                id: "otro".into(),
                status: Some(PlanStatus::Completed),
                text: None
            }
        ));
        // La lista entera: lo que ya no viene queda borrado.
        assert!(apply_plan(
            &mut plan,
            PlanChange::Replace {
                items: vec![item("b", PlanStatus::Pending)]
            }
        ));
        assert_eq!(
            plan,
            vec![
                item("b", PlanStatus::Pending),
                item("a", PlanStatus::Deleted)
            ]
        );
    }

    #[test]
    fn clean_title_trims_and_limits() {
        assert_eq!(clean_title("  api  ").as_deref(), Some("api"));
        assert_eq!(clean_title("   "), None);
        let long = "ñ".repeat(MAX_TITLE_CHARS + 10);
        assert_eq!(
            clean_title(&long).map(|t| t.chars().count()),
            Some(MAX_TITLE_CHARS)
        );
    }

    #[test]
    fn strips_cursor_queries() {
        let mut data = b"\x1b[6nhola\x1b[6n".to_vec();
        assert!(remove_first(&mut data, CURSOR_QUERY));
        assert_eq!(data, b"hola\x1b[6n");
        assert_eq!(without(&data, CURSOR_QUERY), b"hola");
        assert!(!remove_first(&mut b"hola".to_vec(), CURSOR_QUERY));
    }
}
