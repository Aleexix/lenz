//! Qué agente corre en una terminal, mirando los procesos que cuelgan de su shell (ADR 0007).
//!
//! Los hooks de Claude Code avisan recién cuando el agente terminó de arrancar, y eso puede tardar
//! varios segundos (carga sus servidores MCP y plugins). Esto lo nota apenas se aprieta Enter, así
//! la pestaña muestra el logo enseguida. Solo dice *qué* agente es: su estado (trabajando, te
//! necesita, terminó) sigue saliendo de los hooks (ADR 0004). Codex y Gemini no tienen hooks, así
//! que para ellos esta es la única forma de saberlo.
//!
//! No mira la salida de la terminal: solo la tabla de procesos del sistema, en un hilo aparte, y
//! solo un rato después de cada Enter.

use std::collections::{HashMap, VecDeque};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};

use lenz_protocol::Event;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tokio::sync::broadcast;

use crate::session::Session;

/// Cuándo se mira después de un Enter. El agente nativo (p. ej. `claude.exe`) aparece enseguida;
/// los que corren sobre node tardan un poco más en lanzar su proceso.
const AFTER_ENTER: &[Duration] = &[
    Duration::from_millis(250),
    Duration::from_millis(800),
    Duration::from_millis(2000),
    Duration::from_millis(5000),
];

/// Si ya se sabe el agente (sin hooks: Codex, Gemini), un Enter solo confirma que sigue vivo.
const STILL_THERE: &[Duration] = &[Duration::from_millis(500)];

/// Programas que ejecutan el CLI de un agente como script.
const RUNTIMES: &[&str] = &["node", "bun", "deno"];

/// El agente que es este proceso, por el nombre del ejecutable o por el paquete que corre.
pub fn agent_of(name: &str, cmd: &[String]) -> Option<&'static str> {
    let base = name.to_ascii_lowercase();
    let base = base
        .strip_suffix(".exe")
        .or_else(|| base.strip_suffix(".cmd"))
        .unwrap_or(&base);
    if base == "claude" {
        return Some("claude");
    }
    // El binario nativo de Codex lleva la plataforma en el nombre (`codex-x86_64-pc-windows-msvc`).
    if base == "codex" || base.starts_with("codex-") {
        return Some("codex");
    }
    if base == "gemini" {
        return Some("gemini");
    }
    if !RUNTIMES.contains(&base) {
        return None;
    }
    let line = cmd.join(" ").to_ascii_lowercase().replace('\\', "/");
    if line.contains("@anthropic-ai/claude-code") {
        Some("claude")
    } else if line.contains("@openai/codex") {
        Some("codex")
    } else if line.contains("@google/gemini-cli") {
        Some("gemini")
    } else {
        None
    }
}

/// Un proceso de la tabla: pid, padre, nombre y argumentos.
pub struct ProcInfo {
    pub pid: u32,
    pub parent: Option<u32>,
    pub name: String,
    pub cmd: Vec<String>,
}

/// El primer agente entre `root` y sus descendientes, buscando a lo ancho (el más cercano a la
/// shell gana: un agente que lanza otro sigue siendo el de afuera).
pub fn find_agent(procs: &[ProcInfo], root: u32) -> Option<&'static str> {
    let mut children: HashMap<u32, Vec<&ProcInfo>> = HashMap::new();
    let mut by_pid: HashMap<u32, &ProcInfo> = HashMap::new();
    for p in procs {
        by_pid.insert(p.pid, p);
        if let Some(parent) = p.parent {
            children.entry(parent).or_default().push(p);
        }
    }
    let mut queue = VecDeque::new();
    if let Some(p) = by_pid.get(&root) {
        queue.push_back(*p);
    }
    let mut seen = 0usize;
    while let Some(p) = queue.pop_front() {
        // Por si la tabla trae un ciclo (pids reusados): nunca más vueltas que procesos.
        seen += 1;
        if seen > procs.len() {
            break;
        }
        if let Some(agent) = agent_of(&p.name, &p.cmd) {
            return Some(agent);
        }
        if let Some(kids) = children.get(&p.pid) {
            queue.extend(kids.iter().copied());
        }
    }
    None
}

/// Revisa en segundo plano qué agente corre en las terminales en las que se apretó Enter.
pub struct AgentDetector {
    tx: mpsc::Sender<Arc<Session>>,
}

impl AgentDetector {
    pub fn new(events: broadcast::Sender<Event>) -> Self {
        let (tx, rx) = mpsc::channel();
        let spawned = std::thread::Builder::new()
            .name("agent-detect".into())
            .spawn(move || run(rx, events));
        if let Err(e) = spawned {
            tracing::warn!(error = %e, "sin detección de agentes por procesos");
        }
        Self { tx }
    }

    /// Se apretó Enter en `session`: mirar en un rato qué corre ahí.
    pub fn check(&self, session: Arc<Session>) {
        // Con hooks activos (Claude Code ya avisó su estado) no hace falta mirar.
        if session.agent_state().0.is_some() {
            return;
        }
        let _ = self.tx.send(session);
    }
}

struct Pending {
    session: Arc<Session>,
    delays: &'static [Duration],
    attempt: usize,
    since: Instant,
}

impl Pending {
    fn due(&self) -> Instant {
        self.since + self.delays[self.attempt]
    }
}

fn run(rx: mpsc::Receiver<Arc<Session>>, events: broadcast::Sender<Event>) {
    let mut sys = match System::new() {
        Ok(sys) => sys,
        Err(e) => {
            tracing::warn!(error = %e, "sin detección de agentes por procesos");
            return;
        }
    };
    let mut pending: Vec<Pending> = Vec::new();
    loop {
        let now = Instant::now();
        let wait = pending
            .iter()
            .map(|p| p.due().saturating_duration_since(now))
            .min()
            .unwrap_or(Duration::from_secs(3600));
        match rx.recv_timeout(wait) {
            Ok(session) => {
                let delays = if session.agent_state().1.is_some() {
                    STILL_THERE
                } else {
                    AFTER_ENTER
                };
                // Un Enter nuevo en la misma terminal vuelve a empezar la cuenta.
                pending.retain(|p| p.session.id != session.id);
                pending.push(Pending {
                    session,
                    delays,
                    attempt: 0,
                    since: Instant::now(),
                });
                continue;
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }

        let now = Instant::now();
        if !pending.iter().any(|p| p.due() <= now) {
            continue;
        }
        let procs = snapshot(&mut sys);
        pending.retain_mut(|p| {
            if p.due() > now {
                return true;
            }
            let Some(root) = p.session.pid() else {
                return false;
            };
            let found = find_agent(&procs, root);
            let settled = apply(&p.session, found, &events);
            p.attempt += 1;
            !settled && p.attempt < p.delays.len()
        });
    }
}

/// La tabla de procesos del sistema. Los argumentos se leen una sola vez por proceso.
fn snapshot(sys: &mut System) -> Vec<ProcInfo> {
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_cmd(UpdateKind::OnlyIfNotSet),
    );
    sys.processes()
        .values()
        .map(|p| ProcInfo {
            pid: p.pid().as_u32(),
            parent: p.parent().map(Pid::as_u32),
            name: p.name().to_string_lossy().into_owned(),
            cmd: p
                .cmd()
                .iter()
                .map(|a| a.to_string_lossy().into_owned())
                .collect(),
        })
        .collect()
}

/// Anota en la sesión el agente encontrado y avisa a los clientes. Devuelve `true` si ya no hace
/// falta volver a mirar: se encontró un agente, o el que había ya no está.
fn apply(
    session: &Session,
    found: Option<&'static str>,
    events: &broadcast::Sender<Event>,
) -> bool {
    let (state, agent) = session.agent_state();
    // Los hooks mandan: si ya informaron un estado, esto no toca nada.
    if state.is_some() {
        return true;
    }
    let next = match (found, agent.as_deref()) {
        (Some(found), current) if current != Some(found) => Some(found.to_string()),
        (Some(_), _) => return true,
        // El agente que se había detectado ya no corre (se salió con Ctrl+C, /quit…).
        (None, Some(_)) => None,
        (None, None) => return false,
    };
    let settled = next.is_some() || found.is_none();
    if session.set_agent_state(None, next.clone(), None) {
        tracing::debug!(session = %session.id, agent = ?next, "agente detectado por procesos");
        let info = session.info();
        let _ = events.send(Event::AgentState {
            session: session.id.clone(),
            state: None,
            agent: next,
            conversation: info.conversation,
        });
    }
    settled
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proc(pid: u32, parent: Option<u32>, name: &str, cmd: &[&str]) -> ProcInfo {
        ProcInfo {
            pid,
            parent,
            name: name.into(),
            cmd: cmd.iter().map(|s| (*s).to_string()).collect(),
        }
    }

    #[test]
    fn reconoce_agentes_por_nombre_y_por_paquete() {
        assert_eq!(agent_of("claude.exe", &[]), Some("claude"));
        assert_eq!(agent_of("claude", &[]), Some("claude"));
        assert_eq!(
            agent_of("codex-x86_64-pc-windows-msvc.exe", &[]),
            Some("codex")
        );
        assert_eq!(agent_of("gemini.cmd", &[]), Some("gemini"));
        let node_claude = [
            "node",
            r"C:\Users\x\AppData\Roaming\npm\node_modules\@anthropic-ai\claude-code\cli.js",
        ];
        let node_claude: Vec<String> = node_claude.iter().map(|s| (*s).to_string()).collect();
        assert_eq!(agent_of("node.exe", &node_claude), Some("claude"));
        let gemini = vec![
            "node".to_string(),
            "/usr/lib/node_modules/@google/gemini-cli/dist/index.js".to_string(),
        ];
        assert_eq!(agent_of("node", &gemini), Some("gemini"));
        assert_eq!(agent_of("powershell.exe", &[]), None);
        assert_eq!(agent_of("node", &["node".into(), "server.js".into()]), None);
    }

    #[test]
    fn busca_entre_los_descendientes_de_la_shell() {
        let procs = [
            proc(1, None, "explorer.exe", &[]),
            proc(10, Some(1), "powershell.exe", &[]),
            proc(11, Some(10), "conhost.exe", &[]),
            proc(12, Some(10), "claude.exe", &[]),
            // Un claude de otra terminal no cuenta.
            proc(20, Some(1), "pwsh.exe", &[]),
        ];
        assert_eq!(find_agent(&procs, 10), Some("claude"));
        assert_eq!(find_agent(&procs, 20), None);
        assert_eq!(find_agent(&procs, 99), None);
    }

    #[test]
    fn gana_el_agente_mas_cercano_a_la_shell() {
        let procs = [
            proc(10, None, "bash", &[]),
            proc(11, Some(10), "codex", &[]),
            proc(12, Some(11), "claude", &[]),
        ];
        assert_eq!(find_agent(&procs, 10), Some("codex"));
    }

    #[test]
    fn no_se_cuelga_con_pids_en_ciclo() {
        let procs = [proc(1, Some(2), "a", &[]), proc(2, Some(1), "b", &[])];
        assert_eq!(find_agent(&procs, 1), None);
    }
}
