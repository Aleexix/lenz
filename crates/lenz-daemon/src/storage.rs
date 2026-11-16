//! Persistencia en SQLite (`rusqlite`). Por ahora guarda el lienzo como un documento JSON
//! (ver `docs/adr/0002-lienzo-en-sqlite.md`). Migraciones en `crates/lenz-daemon/migrations/`.

use std::{
    path::Path,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::Context;
use rusqlite::{params, Connection, OptionalExtension};

/// Migraciones en orden. La versión aplicada se guarda en `PRAGMA user_version`.
const MIGRATIONS: &[&str] = &[include_str!("../migrations/0001_canvas.sql")];

/// Por ahora hay un solo lienzo.
const MAIN_CANVAS: &str = "main";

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

    pub fn load_canvas(&self) -> anyhow::Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        Ok(conn
            .query_row(
                "SELECT document FROM canvas WHERE id = ?1",
                params![MAIN_CANVAS],
                |r| r.get(0),
            )
            .optional()?)
    }

    pub fn save_canvas(&self, document: &str) -> anyhow::Result<()> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or_default();
        self.conn.lock().unwrap().execute(
            "INSERT INTO canvas (id, document, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET document = excluded.document, updated_at = excluded.updated_at",
            params![MAIN_CANVAS, document, now],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canvas_roundtrip() {
        let storage = Storage::in_memory().unwrap();
        assert_eq!(storage.load_canvas().unwrap(), None);
        storage.save_canvas(r#"{"v":1}"#).unwrap();
        storage.save_canvas(r#"{"v":2}"#).unwrap();
        assert_eq!(
            storage.load_canvas().unwrap().as_deref(),
            Some(r#"{"v":2}"#)
        );
    }
}
