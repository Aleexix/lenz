-- Ajustes de la app (idioma, tema…) como documento JSON; el esquema lo define la UI.
CREATE TABLE settings (
    id         TEXT PRIMARY KEY,
    document   TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
