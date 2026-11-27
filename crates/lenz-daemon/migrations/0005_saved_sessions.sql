-- Todas las terminales (no solo las de Claude Code) vuelven como pestañas dormidas si el daemon
-- se reinicia: con su carpeta, su nombre, el programa con que se abrieron y la última pantalla.
-- `conversation` pasa a ser opcional (una shell no tiene).
CREATE TABLE saved_sessions (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL,
    renamed      INTEGER NOT NULL DEFAULT 0,
    cwd          TEXT NOT NULL,
    agent        TEXT,
    conversation TEXT,
    -- Programa y argumentos (JSON), o NULL para la shell por defecto.
    command      TEXT,
    -- Últimos bytes de la pantalla al apagarse el daemon.
    screen       BLOB,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
);

INSERT INTO saved_sessions (id, title, renamed, cwd, agent, conversation, created_at, updated_at)
    SELECT id, title, renamed, cwd, agent, conversation, created_at, updated_at
    FROM resumable_sessions;

DROP TABLE resumable_sessions;
ALTER TABLE saved_sessions RENAME TO resumable_sessions;
