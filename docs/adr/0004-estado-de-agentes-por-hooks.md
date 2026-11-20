# ADR 0004 — Estado de los agentes por hooks de Claude Code

- **Estado:** aceptada
- **Fecha:** 2026-11-19

## Contexto

La vista Terminal debe mostrar en cada pestaña si el agente está trabajando, si espera al usuario, si terminó o si falló. La regla 6 de la arquitectura pide sacarlo de hooks o salida estructurada, no de la salida de la terminal. Lo normal es abrir una terminal y escribir `claude` a mano, así que pasarle los hooks solo al lanzarlo como agente (`--settings`) no alcanza.

## Decisión

- Al arrancar, el daemon registra sus hooks en `~/.claude/settings.json` (o `$CLAUDE_CONFIG_DIR`): ejecutan su propio binario, `lenz-daemon --hook <evento>`. Quita los de Lenz que hubiera (otro binario, p. ej. el de desarrollo) y agrega los suyos, sin tocar los del usuario. Solo escribe si algo cambió, y antes guarda `settings.json.lenz-backup`. El usuario lo aprobó (2026-11-19).
- Eventos: `UserPromptSubmit` y `PostToolUse` → trabajando; `Notification` (permiso o pregunta; no `idle_prompt`) → te necesita; `Stop` → terminó; `SessionStart` y `SessionEnd` → sin estado.
- Cada sesión lleva `LENZ_SESSION_ID` y `LENZ_HOOK_ENDPOINT` (el pipe/socket de su daemon). Sin `LENZ_SESSION_ID` (Claude Code fuera de Lenz) el hook sale al instante. Con él, manda `Request::SetAgentState`; el daemon lo guarda en la sesión (`SessionInfo.agent_state`) y lo reenvía a todos los clientes como `Event::AgentState`; la app lo emite a la UI como el evento `agent-state`. Protocolo v13.
- Cada aviso del hook dice también qué agente corre (`agent`, hoy siempre `claude`; `SessionEnd` lo borra). Así la pestaña muestra el logo de Claude aunque se haya escrito `claude` a mano en una shell, y vuelve al de la terminal al salir.
- El rojo (falló) y el verde al salir los da el código de salida del proceso.
- El nombre de la pestaña sigue el título que pone el programa (OSC 0/2, p. ej. `claude --name`), salvo que el usuario la haya renombrado en Lenz (`SessionInfo.renamed`).

## Consecuencias

- Las sesiones de Claude Code que ya estaban abiertas no tienen los hooks hasta reiniciarlas.
- Fuera de Lenz cada evento lanza un proceso que sale enseguida. Si se desinstala Lenz, los hooks quedan apuntando a un binario que no existe hasta quitarlos (Claude Code lo reporta como error del hook, sin frenar).
- Otros agentes (Codex, Gemini…) necesitarán su propio mecanismo.
- El hook nunca falla ni escribe en stdout, y se rinde a los 2 s si el daemon no contesta.
