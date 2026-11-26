-- Vista Terminal de cada proyecto (paneles, orden de pestañas y grupos) como documento JSON:
-- el esquema lo define la UI (`apps/desktop/src/terminal/workspace-persistence.ts`). Ver ADR 0006.
CREATE TABLE workspace (
    id         TEXT PRIMARY KEY,
    document   TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
