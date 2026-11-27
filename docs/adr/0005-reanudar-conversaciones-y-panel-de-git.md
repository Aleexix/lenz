# ADR 0005 — Reanudar conversaciones de Claude y panel de git

- **Estado:** aceptada
- **Fecha:** 2026-11-19

## Contexto

Dos pedidos del usuario para la vista Terminal, elegidos entre maquetas (opción A de cada una):

- **Seguir como lo dejaste:** cuando una pestaña de Claude se cierra (el proceso termina o el daemon se reinicia, p. ej. al recompilarlo o al reiniciar el equipo), poder retomar la conversación.
- **Panel de git:** un ícono de git al lado del de la carpeta que abre, en la barra lateral, la rama, los cambios, el mensaje (escrito por IA si se quiere) y "Commit y push".

## Decisión

### Reanudar

- Cada hook de Claude Code trae el `session_id` de la conversación. El hook lo manda en `Request::SetAgentState.conversation` y el daemon lo guarda en la sesión (`SessionInfo.conversation`). No se borra al salir de Claude: es lo que se reanuda.
- Las pestañas con conversación se guardan en SQLite (tabla `resumable_sessions`, migración 0003). Se borran al cerrar la pestaña.
- Al arrancar, el daemon carga esas filas como pestañas **dormidas** (`SessionInfo.dormant`): sin proceso, `exited`, primero en `ListSessions`. `CloseSession` también las quita. No cuentan para el apagado por inactividad y el lienzo no las muestra.
- La UI muestra una tarjeta "Reanudar conversación / Cerrar pestaña" sobre toda pestaña terminada con conversación. Reanudar abre `claude --resume <id>` en la misma carpeta, en el mismo lugar de la barra, y cierra la vieja.
- Protocolo v15.

### Panel de git

- Git por CLI desde el daemon (regla 7): `Request::GitPanel` (`status --porcelain=v1 --branch`), `GitStage`, `GitCommit` (sin nada preparado, el commit lleva todos los cambios, como VS Code), `GitPush` (la primera vez, `push -u origin HEAD`). `GIT_TERMINAL_PROMPT=0`: si git pidiera usuario o clave, falla en vez de colgarse.
- `SuggestCommitMessage` corre `claude -p --model haiku` en la raíz del repositorio, con el diff (hasta 60 KB) y los últimos commits por stdin, y devuelve la primera línea. Sin `LENZ_SESSION_ID`, así sus hooks no pintan ninguna pestaña. Corta a los 90 s.
- La app espera hasta 180 s esos pedidos (commit, push y sugerencia); el resto sigue con 10 s.
- La barra lateral muestra el explorador o el panel de git (`explorer-store.sidebar`). Los dos íconos van en la esquina de la barra de pestañas, siempre visibles: el activo en azul; un clic en el activo cierra la barra.
- Protocolo v14 (el panel), v15 (reanudar).

### Avisos

- `Notification` (te necesita) y `Stop` (terminó), si no estás mirando esa pestaña: notificación del sistema, tono y aviso en el ícono del proyecto en el rail (número azul = te necesitan; punto verde = alguno terminó y no lo miraste). El punto verde se borra al mirar la pestaña.

## Consecuencias

- Reanudar usa `claude` del PATH: las variables de entorno de un perfil personalizado no se recuperan.
- Una pestaña de shell donde se usó Claude vuelve, tras reiniciar el daemon, como dormida con su última conversación.
- La sugerencia de mensaje gasta una llamada corta del plan de Claude del usuario cada vez que se pide.
- Las notificaciones de Windows no tienen botones: clicarlas trae Lenz al frente (lo que haga el sistema).
- Claude escribe la conversación con el primer mensaje, pero `SessionStart` llega antes. Por eso el hook solo informa el `session_id` si su `transcript_path` ya existe. Y si aun así llega un `claude --resume <id>` sin archivo (de terminales guardadas antes de este filtro), el daemon lo abre sin `--resume` (`resume.rs`) en vez de fallar con "No conversation found".
