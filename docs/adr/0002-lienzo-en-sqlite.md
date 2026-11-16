# ADR 0002 — El lienzo se guarda en SQLite como un documento JSON

- **Estado:** aceptada
- **Fecha:** 2026-11-15

## Contexto

Al cerrar la app se perdía todo lo del lienzo menos las terminales: posiciones, conexiones, grupos, tareas y notas. La arquitectura (§7.3, §11) define que el daemon es dueño de la persistencia, en SQLite. El esquema de los nodos todavía cambia seguido (tareas con prioridad, etiquetas, descripción…).

## Decisión

- El daemon agrega **`rusqlite`** (con `bundled`: SQLite se compila con el daemon, igual en Windows y macOS) y una base `lenz.db` en su carpeta de datos. Las migraciones van en `crates/lenz-daemon/migrations/` y la versión aplicada se guarda en `PRAGMA user_version`.
- Por ahora el lienzo se guarda **entero, como un documento JSON** en la tabla `canvas`. El daemon no interpreta su contenido; el esquema lo define y lo versiona la UI (`apps/desktop/src/canvas/persistence.ts`).
- Protocolo v2: `Request::LoadCanvas` → `Response::Canvas { document }` y `Request::SaveCanvas { document }`.
- La UI guarda con _debounce_ después de cada cambio y restaura al arrancar. Las terminales guardan solo su posición: su estado lo sigue dando la sesión viva del daemon.

## Consecuencias

- El lienzo sobrevive al cierre de la app y al reinicio del daemon.
- Cambiar el esquema de un nodo no requiere migración SQL, pero la UI debe tolerar documentos viejos (campos con valores por defecto).
- Cuando haga falta consultar nodos desde el daemon (agentes, worktrees por tarea), se pasará a tablas por nodo con una migración que lea este documento.
- Subir `PROTOCOL_VERSION` hace que la app reinicie el daemon una vez: las terminales abiertas en ese momento se cierran.
