# ADR 0007 — Qué agente corre en una terminal, por sus procesos

- **Estado:** aceptada
- **Fecha:** 2026-11-25

## Contexto

La pestaña de una terminal muestra el logo del agente que corre en ella (ADR 0004). Cuando se escribe `claude` a mano en una shell, el logo llega con el hook `SessionStart`, y ese hook corre recién cuando Claude Code terminó de arrancar, con sus servidores MCP y plugins ya cargados. Eso tarda varios segundos, y la pestaña sigue mostrando el ícono de la shell mientras tanto. Codex y Gemini no tienen hooks: si se escriben a mano, su logo no aparece nunca.

La regla 6 prohíbe sacar el estado de un agente de la salida de la terminal. Saber _qué_ programa corre no es leer la salida: el sistema operativo lo informa en su tabla de procesos.

## Decisión

- El daemon mira los procesos que cuelgan del proceso principal de cada sesión (`Session::pid`) con el crate `sysinfo`, solo con la parte de procesos (`default-features = false`, `features = ["system"]`). Funciona igual en Windows y en macOS, sin llamar a `tasklist` ni a `ps`.
- No consulta todo el tiempo: mira 250 ms, 0,8 s, 2 s y 5 s después de cada Enter que llega con `Request::WriteInput`, y deja de mirar en cuanto encuentra el agente. Si el agente ya se conoce y no tiene hooks, un Enter solo confirma que sigue vivo (una mirada a los 500 ms). Todo pasa en un hilo propio (`agent-detect`), fuera del runtime de tokio.
- El agente se reconoce por el nombre del ejecutable (`claude`, `codex`, `codex-<plataforma>`, `gemini`) o, si es `node`/`bun`/`deno`, por el paquete que ejecuta (`@anthropic-ai/claude-code`, `@openai/codex`, `@google/gemini-cli`). Gana el más cercano a la shell.
- El resultado se guarda en `SessionInfo.agent` y se avisa con el `Event::AgentState` de siempre, con `state: None`. **No cambia el protocolo.**
- Los hooks mandan: si una sesión ya tiene estado por hooks, la detección no la toca. Si el agente detectado ya no corre (se salió con Ctrl+C o `/quit`), se borra en el próximo Enter.

## Consecuencias

- El logo de Claude aparece apenas se aprieta Enter, sin esperar el `SessionStart`. El de Codex y el de Gemini aparecen aunque no tengan hooks.
- Dependencia nueva: `sysinfo`. Cada revisión lee la tabla de procesos del sistema; en Windows cuesta unos milisegundos y solo ocurre unas pocas veces después de un Enter.
- Si un agente se lanza de una forma que no está en la lista (otro nombre u otro paquete), no se detecta y se sigue dependiendo de los hooks. Para sumar un agente hay que agregarlo en `agent_of` (`agent_detect.rs`).
- La detección no da estado (trabajando, te necesita, terminó): eso sigue siendo solo de los hooks.
