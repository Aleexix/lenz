-- Lienzo guardado como documento JSON (el esquema lo define la UI; ver docs/adr/0002).
CREATE TABLE canvas (
    id         TEXT PRIMARY KEY,
    document   TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
