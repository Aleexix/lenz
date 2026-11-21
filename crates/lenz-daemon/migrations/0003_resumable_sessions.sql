-- Pestañas con una conversación de Claude Code: si el daemon se reinicia, vuelven como
-- pestañas "dormidas" que se pueden reanudar con `claude --resume`.
CREATE TABLE resumable_sessions (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL,
    renamed      INTEGER NOT NULL DEFAULT 0,
    cwd          TEXT NOT NULL,
    agent        TEXT,
    conversation TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
);
