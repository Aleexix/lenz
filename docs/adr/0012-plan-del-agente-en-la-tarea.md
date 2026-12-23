# ADR 0012 — El plan del agente marca los checks de su tarea

- **Estado:** aceptada
- **Fecha:** 2026-12-23

## Contexto

En el lienzo, una tarea se conecta a la terminal de un agente. El usuario quiere ver avanzar la tarea sola: que los pasos del plan que arma el agente aparezcan como checks y se marquen a medida que los termina.

## Decisión

- **El canal principal es un comando propio, `lenz plan`.** Las herramientas de lista de pasos de Claude Code (`TaskCreate`…) existen en `claude -p` pero no en las sesiones interactivas de la versión 2.1.357, así que Lenz no puede depender de ellas. El daemon deja en `<datos>/cli` un `lenz` (script de shell y, en Windows, también `lenz.cmd`) que llama a su copia fija con `--plan`, y pone esa carpeta primera en el PATH de cada sesión (`plan_cli.rs`). El agente lo usa con su herramienta de comandos, que existe en cualquier modelo o versión: `lenz plan set "a" "b"`, `start N`, `done N`, `undo N`, `remove N` y `lenz plan` para verlo. Manda `Request::UpdatePlan` al daemon de su sesión (`LENZ_HOOK_ENDPOINT`). No hay que instalar ni configurar nada.
- **El agente se entera en el hook de `SessionStart`**, que en una terminal de Lenz devuelve un `additionalContext` corto explicando `lenz plan`. Se comprobó con `claude -p` que el texto llega.
- **Si el agente sí tiene su lista de pasos, también cuenta (regla 6: hooks, no la pantalla).** El hook de `PostToolUse` que ya registra Lenz (ADR 0004) recibe las herramientas de la lista de pasos de Claude Code: `TaskCreate` (el id del paso viene en `tool_response.task.id`), `TaskUpdate` (`taskId`, `status`, `subject`) y `TodoWrite` de versiones anteriores (la lista entera). `hooks.rs` lo convierte en un `PlanChange` y lo manda en el mismo `SetAgentState`. Los ids llevan la conversación delante, porque Claude Code numera desde `1` en cada una.
- **El daemon guarda el plan de cada sesión** (en memoria, hasta 200 pasos) y lo publica en `SessionInfo.plan` y en `Event::AgentState.plan` cuando cambia. Los pasos borrados quedan como `deleted` para que la UI quite su check.
- **La UI lo vuelca en las tareas conectadas** a la terminal, en cualquier sentido de la conexión (`canvas/agent-plan.ts`). Cada paso es un check con `plan` = id del paso, y los checks escritos a mano no se tocan. Un paso solo se vuelve a volcar si el agente lo cambió, así un check que el usuario borró o desmarcó no reaparece. El volcado corre al cambiar el plan, al conectar una tarea y al abrir el lienzo. Como el plan está en `SessionInfo`, lo que pasó con la app cerrada o en otro proyecto se pone al día al volver.
- **Protocolo 25, aditivo.** Son campos con `#[serde(default)]`: un daemon viejo los ignora, así que `MIN_DAEMON_PROTOCOL` no sube y actualizar no reinicia las terminales.

## Consecuencias

- `lenz plan` le sirve a cualquier agente, pero por ahora solo a Claude Code se le explica solo, porque es el único con hooks. A Codex habría que decírselo en su mensaje o en su `AGENTS.md`.
- Al reiniciar el daemon se pierde el plan en memoria, pero los checks ya volcados quedan guardados en el lienzo.
- Si una terminal está conectada a varias tareas, el plan va a todas.
