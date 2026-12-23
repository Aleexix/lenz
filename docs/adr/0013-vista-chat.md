# ADR 0013 — Vista Chat: las conversaciones de Claude Code como chat

- **Estado:** aceptada
- **Fecha:** 2026-12-23

## Contexto

El usuario quiere una vista tipo Claude Desktop o ChatGPT Desktop para seguir las sesiones sin la terminal: la lista de conversaciones del proyecto y cada una como chat, con la opción de escribirle.

## Decisión

- **Se leen los archivos de Claude Code, no la pantalla (regla 6).** Cada conversación es `<cuenta>/projects/<carpeta>/<id>.jsonl`, donde `<carpeta>` es la ruta de inicio con todo lo que no es letra o número cambiado por `-`. Se buscan en todas las cuentas (`claude_accounts::discover`). El daemon (`chat.rs`) los lee, nunca la UI.
- **Solo los mensajes.** De cada línea quedan los mensajes escritos por el usuario (sin `isMeta` ni `isSidechain`), el texto, el razonamiento no vacío y las herramientas del agente, y los resultados de las herramientas. El resto (pedidos a la API, adjuntos, modos) se descarta. Los textos largos se recortan: 6.000 caracteres por herramienta y 60.000 por mensaje. Las imágenes solo se marcan.
- **Título:** el que puso el usuario (`custom-title`), si no el que generó Claude (`ai-title`), y si no el primer mensaje. Se busca en los primeros y los últimos 256 KB del archivo.
- **En vivo, por posición.** `ReadChat { from }` devuelve los mensajes desde ese byte hasta la última línea completa, y la posición siguiente. Al abrir una conversación, desde 0 llegan los últimos 400 mensajes. Después, la UI pregunta cada 1,2 s solo por lo nuevo. No se vigila con `notify` porque se sigue un único archivo y preguntar por su tamaño es barato.
- **Escribirle es escribir en su terminal.** Una conversación está viva si una sesión del daemon la informa como suya (`SessionInfo.conversation`, por los hooks). La caja de texto manda el mensaje a esa terminal con `WriteInput` (varias líneas como pegado entre corchetes, y el Enter aparte). Una conversación sin terminal se reanuda en una nueva con `claude --resume <id>`, con `CLAUDE_CONFIG_DIR` si es de otra cuenta.
- **Las terminales del Chat no tienen nodo en el lienzo.** Un chat nuevo o reanudado corre en segundo plano: su sesión se marca "solo chat" (`chatOnly` en `workspace-store`, guardado en la tabla `workspace` con la clave `lenz:chat-only`) y el lienzo no la muestra hasta que se pulsa "Ver en el lienzo" (ADR 0014). Si la conversación está cerrada, ese botón la reanuda en una terminal con nodo.
- **Permisos con botones.** Si el agente espera (`needsInput`) y la última respuesta tiene una herramienta sin resultado, esa es la que pide permiso: la tarjeta mueve el menú de Claude como el teclado: Enter (permitir), flecha abajo y Enter (permitir siempre) o Esc (rechazar). Una pregunta de `AskUserQuestion` con una sola pregunta de opción única muestra sus opciones (flecha abajo tantas veces como haga falta, y Enter). La herramienta la avisa el hook `PreToolUse` (`SessionInfo.tool`), que llega antes que el archivo de la conversación. Lo demás se contesta en la terminal.
- **Comandos `/`.** La caja ofrece los comandos de Claude Code que responden en la conversación (los que abren un menú propio se usan en la terminal) y los del usuario: `.claude/commands/*.md` y skills, del proyecto y de la cuenta, leídos con `ListDir`/`ReadFile`. La salida de los comandos locales (`<local-command-stdout>`) se muestra en el chat. Si la terminal pasa a otra conversación (`/clear`), el chat la sigue.
- **Encabezado y lista.** `ReadChat` trae además el modelo, la rama de git y los tokens de contexto de lo último leído; `ListChats`, el comienzo de la última respuesta (`preview`). La lista agrupa las anteriores en hoy, ayer, esta semana y más antiguas.
- **Escribir mientras Claude trabaja.** Lo que se envía con Claude ocupado va a una cola de la vista y sale de a un mensaje cuando queda libre. Detener manda Esc a su terminal. El último mensaje del usuario se puede reintentar (se manda igual) o editar (vuelve a la caja); no se rebobina la conversación.
- **Nombres, fijadas y archivadas** son preferencias de Lenz (`chatTitles`, `chatPinned`, `chatArchived` en los ajustes del daemon): no se escribe en los archivos de Claude Code.
- **Buscar dentro de los mensajes** lo hace el daemon (`SearchChats`): recorre los `.jsonl` del proyecto, primero con una búsqueda rápida en el archivo entero y después línea por línea para sacar el pedazo donde aparece (solo mensajes del usuario y respuestas de Claude).
- **Avisos.** Las terminales del Chat avisan con el nombre de su conversación; al volver a Lenz dentro de los 5 minutos siguientes, se abre esa conversación. La vista Chat muestra cuántas te necesitan o terminaron sin que las vieras. Mirarla en el Chat cuenta como verla.
- **Protocolo 26, con `MIN_DAEMON_PROTOCOL` en 26.** La app usa los pedidos nuevos (`ListChats`, `ReadChat`), que un daemon viejo no entiende. Al actualizar, las terminales vuelven dormidas una vez (ADR 0008). El 27 suma `SearchChats` y sube `MIN_DAEMON_PROTOCOL` a 27.

## Consecuencias

- Depende del formato interno de Claude Code. Si cambia, solo hay que tocar `chat.rs`, y lo que no se entiende se ignora sin romper nada.
- Las teclas de los permisos siguen el menú actual de Claude Code (primera opción sí, segunda siempre, Esc no). Si cambia, hay que ajustar `AskCard`.
- Por ahora solo Claude Code. Codex guarda sus sesiones en otro formato.
