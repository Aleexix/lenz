# ADR 0006 — La vista Terminal de cada proyecto se guarda en SQLite

- **Estado:** aceptada
- **Fecha:** 2026-11-25

## Contexto

Las sesiones sobreviven al cierre de la app porque viven en el daemon, pero la forma en que el usuario las había ordenado se perdía al reiniciar. Se perdían los paneles de la vista dividida con sus proporciones, el orden de las pestañas, la pestaña activa de cada panel y los grupos de pestañas (nombre, color y si están contraídos). Al volver, todas las sesiones aparecían en un solo panel. Ese estado vivía solo en `workspace-store.ts`, en memoria.

## Decisión

- Se sigue el mismo camino que el lienzo (ADR 0002). Hay una tabla nueva, `workspace` (migración `0004_workspace.sql`), con **un documento JSON por proyecto** (`id` = id del proyecto; `""` cuando no hay ninguno). El daemon no interpreta el documento: su esquema lo define y lo versiona la UI en `apps/desktop/src/terminal/workspace-persistence.ts`.
- Es una tabla aparte y no otra fila de `canvas`, porque son documentos distintos con ciclos de vida distintos: la carga del lienzo, su historial y la migración de `"main"` no tienen que ver la vista Terminal.
- Protocolo v17: `Request::LoadWorkspace { workspace }` → `Response::Workspace { document }` y `Request::SaveWorkspace { workspace, document }`.
- La UI trae la vista guardada la primera vez que abre cada proyecto durante el arranque, ya con los ajustes cargados, porque antes no se sabe cuál es el proyecto. Lo guardado manda: si hay pestañas que no estaban, se suman al final del panel con el foco. Las sesiones guardadas que ya no existen se descartan al ajustar a las sesiones vivas, y ese ajuste espera a tener la lista del daemon. Se guarda con _debounce_ (600 ms) después de cada cambio, y solo en los proyectos cuya vista ya se leyó, para no pisar una buena con una vacía si la carga falla.
- Un documento inválido (otra versión, roto o imposible, como una sesión en dos paneles o un panel sin grupo) se descarta entero y la vista empieza de cero. Lo que se puede arreglar se arregla: colores desconocidos, foco perdido o `seq` atrasado.

## Consecuencias

- Paneles, orden, pestaña activa y grupos sobreviven al cierre de la app y al reinicio del daemon. Las pestañas dormidas mantienen su id, así que vuelven a su lugar.
- `providers` (el ícono del agente de cada sesión) y `assigned` (el proyecto de las sesiones que no están en la carpeta de ninguno) siguen solo en memoria. Al reiniciar la app, una sesión de ese tipo pasa al proyecto que se esté viendo.
- Subir `PROTOCOL_VERSION` hace que la app reinicie el daemon una vez: las terminales abiertas en ese momento se cierran.
- Las filas de los proyectos que se borran quedan en la tabla. Son pocas y chicas, y se pueden limpiar cuando haya un `DeleteProject`.
