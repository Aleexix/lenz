//! Persistencia en SQLite (`rusqlite`). Guarda los lienzos (uno por proyecto) y los ajustes como documentos JSON
//! (ver `docs/adr/0002-lienzo-en-sqlite.md`). Migraciones en `crates/lenz-daemon/migrations/`.

use std::{
    path::Path,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::Context;
use rusqlite::{params, Connection, OptionalExtension};

/// Migraciones en orden. La versión aplicada se guarda en `PRAGMA user_version`.
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/0001_canvas.sql"),
    include_str!("../migrations/0002_settings.sql"),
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

    pub fn save_canvas(&self, id: &str, document: &str) -> anyhow::Result<()> {
        let now = now_ms();
        self.conn.lock().unwrap().execute(
            "INSERT INTO canvas (id, document, updated_at) VALUES (?1, ?2, ?3)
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
