//! Persistencia en SQLite (`rusqlite`). Guarda los lienzos (uno por proyecto) y los ajustes como documentos JSON
//! (ver `docs/adr/0002-lienzo-en-sqlite.md`). Migraciones en `crates/lenz-daemon/migrations/`.

use std::{
    path::Path,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::Context;
use lenz_protocol::{SessionId, SessionInfo};
use rusqlite::{params, Connection, OptionalExtension};

/// Migraciones en orden. La versión aplicada se guarda en `PRAGMA user_version`.
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/0001_canvas.sql"),
    include_str!("../migrations/0002_settings.sql"),
    include_str!("../migrations/0003_resumable_sessions.sql"),
    include_str!("../migrations/0004_workspace.sql"),
    include_str!("../migrations/0005_saved_sessions.sql"),
];

/// Por ahora hay un solo documento de ajustes.
const APP_SETTINGS: &str = "app";

pub struct Storage {
    conn: Mutex<Connection>,
}

impl Storage {
    /// Abre (o crea) la base de datos y aplica las migraciones pendientes.
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let conn = Connection::open(path)
            .with_context(|| format!("no se pudo abrir {}", path.display()))?;
        Self::init(conn)
    }

    #[cfg(test)]
    fn in_memory() -> anyhow::Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(mut conn: Connection) -> anyhow::Result<Self> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        let current: usize = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(current) {
            let tx = conn.transaction()?;
            tx.execute_batch(sql)
                .with_context(|| format!("falló la migración {}", i + 1))?;
            tx.pragma_update(None, "user_version", i + 1)?;
            tx.commit()?;
            tracing::info!(version = i + 1, "migración aplicada");
        }
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// Lienzo `id` (el id del proyecto; `"main"` es el de antes de los proyectos).
    pub fn load_canvas(&self, id: &str) -> anyhow::Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        Ok(conn
            .query_row(
                "SELECT document FROM canvas WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// Todos los lienzos guardados, el último cambiado primero.
    pub fn all_canvases(&self) -> anyhow::Result<Vec<String>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT document FROM canvas ORDER BY updated_at DESC")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn save_canvas(&self, id: &str, document: &str) -> anyhow::Result<()> {
        let now = now_ms();
        self.conn.lock().unwrap().execute(
            "INSERT INTO canvas (id, document, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET document = excluded.document, updated_at = excluded.updated_at",
            params![id, document, now],
        )?;
        Ok(())
    }

    /// Vista Terminal del proyecto `id` (paneles, orden de las pestañas y grupos).
    pub fn load_workspace(&self, id: &str) -> anyhow::Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        Ok(conn
            .query_row(
                "SELECT document FROM workspace WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .optional()?)
    }

    pub fn save_workspace(&self, id: &str, document: &str) -> anyhow::Result<()> {
        let now = now_ms();
        self.conn.lock().unwrap().execute(
            "INSERT INTO workspace (id, document, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET document = excluded.document, updated_at = excluded.updated_at",
            params![id, document, now],
        )?;
        Ok(())
    }

    pub fn load_settings(&self) -> anyhow::Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        Ok(conn
            .query_row(
                "SELECT document FROM settings WHERE id = ?1",
                params![APP_SETTINGS],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// Terminales de antes de reiniciar el daemon: vuelven dormidas, para reanudar su conversación
    /// de Claude o reabrirlas en la misma carpeta (ver `docs/adr/0005` y `0008`).
    pub fn load_resumable(&self) -> anyhow::Result<Vec<SessionInfo>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, title, renamed, cwd, agent, conversation, command FROM resumable_sessions
             ORDER BY created_at",
        )?;
        let rows = stmt.query_map([], |r| {
            let command: Option<String> = r.get(6)?;
            Ok(SessionInfo {
                id: SessionId(r.get(0)?),
                title: r.get(1)?,
                renamed: r.get(2)?,
                cwd: r.get(3)?,
                cols: 100,
                rows: 30,
                exited: true,
                exit_code: None,
                agent_state: None,
                agent: r.get(4)?,
                conversation: r.get(5)?,
                command: command.and_then(|c| serde_json::from_str(&c).ok()),
                dormant: true,
                plan: Vec::new(),
                tool: None,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Guarda (o actualiza) una terminal, para que vuelva dormida si el daemon se reinicia.
    pub fn save_resumable(&self, info: &SessionInfo) -> anyhow::Result<()> {
        let now = now_ms();
        let command = info
            .command
            .as_ref()
            .map(serde_json::to_string)
            .transpose()?;
        self.conn.lock().unwrap().execute(
            "INSERT INTO resumable_sessions
               (id, title, renamed, cwd, agent, conversation, command, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
             ON CONFLICT(id) DO UPDATE SET title = excluded.title, renamed = excluded.renamed,
               agent = COALESCE(excluded.agent, resumable_sessions.agent),
               conversation = COALESCE(excluded.conversation, resumable_sessions.conversation),
               updated_at = excluded.updated_at",
            params![
                info.id.0,
                info.title,
                info.renamed,
                info.cwd,
                info.agent,
                info.conversation,
                command,
                now
            ],
        )?;
        Ok(())
    }

    /// Guarda la última pantalla de una terminal (al apagar el daemon).
    pub fn save_screen(&self, id: &SessionId, screen: &[u8]) -> anyhow::Result<()> {
        self.conn.lock().unwrap().execute(
            "UPDATE resumable_sessions SET screen = ?2 WHERE id = ?1",
            params![id.0, screen],
        )?;
        Ok(())
    }

    /// La última pantalla guardada de una terminal dormida.
    pub fn load_screen(&self, id: &SessionId) -> anyhow::Result<Option<Vec<u8>>> {
        Ok(self
            .conn
            .lock()
            .unwrap()
            .query_row(
                "SELECT screen FROM resumable_sessions WHERE id = ?1",
                params![id.0],
                |r| r.get::<_, Option<Vec<u8>>>(0),
            )
            .optional()?
            .flatten())
    }

    pub fn delete_resumable(&self, id: &SessionId) -> anyhow::Result<()> {
        self.conn.lock().unwrap().execute(
            "DELETE FROM resumable_sessions WHERE id = ?1",
            params![id.0],
        )?;
        Ok(())
    }

    pub fn save_settings(&self, document: &str) -> anyhow::Result<()> {
        self.conn.lock().unwrap().execute(
            "INSERT INTO settings (id, document, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET document = excluded.document, updated_at = excluded.updated_at",
            params![APP_SETTINGS, document, now_ms()],
        )?;
        Ok(())
    }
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
    fn resumable_sessions_roundtrip() {
        let storage = Storage::in_memory().unwrap();
        let mut info = SessionInfo {
            id: SessionId("s1-1".into()),
            title: "revisar-hooks".into(),
            renamed: true,
            cwd: "C:/PROJECTS/Lenz".into(),
            cols: 80,
            rows: 24,
            exited: false,
            exit_code: None,
            agent_state: None,
            agent: Some("claude".into()),
            conversation: None,
            command: Some(vec!["claude".into(), "--name".into(), "api".into()]),
            dormant: false,
            plan: Vec::new(),
            tool: None,
        };
        // También sin conversación: una shell vuelve dormida, con su programa.
        storage.save_resumable(&info).unwrap();
        let shell = storage.load_resumable().unwrap();
        assert_eq!(shell.len(), 1);
        assert_eq!(shell[0].conversation, None);
        assert_eq!(shell[0].command, info.command);
        assert_eq!(storage.load_screen(&info.id).unwrap(), None);
        storage.save_screen(&info.id, b"PS Lenz> ").unwrap();
        assert_eq!(
            storage.load_screen(&info.id).unwrap().as_deref(),
            Some(&b"PS Lenz> "[..])
        );

        info.conversation = Some("abc".into());
        storage.save_resumable(&info).unwrap();
        info.conversation = Some("def".into());
        info.agent = None;
        storage.save_resumable(&info).unwrap();
        // Una actualización sin conversación no borra la que había.
        info.conversation = None;
        storage.save_resumable(&info).unwrap();
        let loaded = storage.load_resumable().unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].conversation.as_deref(), Some("def"));
        // El agente se recuerda aunque ya haya salido.
        assert_eq!(loaded[0].agent.as_deref(), Some("claude"));
        assert!(loaded[0].dormant && loaded[0].exited && loaded[0].renamed);

        storage.delete_resumable(&info.id).unwrap();
        assert!(storage.load_resumable().unwrap().is_empty());
    }

    #[test]
    fn workspace_roundtrip() {
        let storage = Storage::in_memory().unwrap();
        assert_eq!(storage.load_workspace("p-1").unwrap(), None);
        storage.save_workspace("p-1", r#"{"v":1}"#).unwrap();
        storage.save_workspace("p-1", r#"{"v":2}"#).unwrap();
        storage.save_workspace("", r#"{"v":3}"#).unwrap();
        assert_eq!(
            storage.load_workspace("p-1").unwrap().as_deref(),
            Some(r#"{"v":2}"#)
        );
        assert_eq!(
            storage.load_workspace("").unwrap().as_deref(),
            Some(r#"{"v":3}"#)
        );
        // No se mezcla con el lienzo del mismo proyecto.
        assert_eq!(storage.load_canvas("p-1").unwrap(), None);
    }

    #[test]
    fn canvas_roundtrip() {
        let storage = Storage::in_memory().unwrap();
        assert_eq!(storage.load_canvas("main").unwrap(), None);
        storage.save_canvas("main", r#"{"v":1}"#).unwrap();
        storage.save_canvas("main", r#"{"v":2}"#).unwrap();
        assert_eq!(
            storage.load_canvas("main").unwrap().as_deref(),
            Some(r#"{"v":2}"#)
        );
        // Cada proyecto tiene el suyo.
        storage.save_canvas("p-1", r#"{"v":9}"#).unwrap();
        assert_eq!(
            storage.load_canvas("p-1").unwrap().as_deref(),
            Some(r#"{"v":9}"#)
        );
        assert_eq!(storage.load_canvas("p-2").unwrap(), None);
        assert_eq!(
            storage.load_canvas("main").unwrap().as_deref(),
            Some(r#"{"v":2}"#)
        );
    }

    #[test]
    fn settings_roundtrip() {
        let storage = Storage::in_memory().unwrap();
        assert_eq!(storage.load_settings().unwrap(), None);
        storage.save_settings(r#"{"language":"en"}"#).unwrap();
        assert_eq!(
            storage.load_settings().unwrap().as_deref(),
            Some(r#"{"language":"en"}"#)
        );
    }
}
