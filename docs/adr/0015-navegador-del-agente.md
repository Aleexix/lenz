# ADR 0015 — Navegador del agente en el lienzo

- **Estado:** aceptada (primera versión)
- **Fecha:** 2026-12-30

## Contexto

Al programar una web, Claude Code puede probarla en un navegador con el MCP de Playwright, pero esa ventana queda fuera de Lenz y el usuario no ve qué hace. La idea (anotada en `IDEAS.md`) es que el navegador viva en el lienzo, unido a la terminal del agente, y que el usuario lo vea en vivo y pueda tomar el control.

## Decisión

- **Un navegador por nodo, abierto por el daemon** (`browser.rs`): Edge o Chrome del sistema (Edge primero en Windows, Chrome primero en macOS), en modo `--headless=new` (sin ventana), con su propio perfil en `<datos>/browsers/<id>/profile` y el puerto de depuración (CDP) en `127.0.0.1`. El puerto se elige libre y fijo al abrir, para escribirlo antes en la configuración del MCP. El id del nodo es el del navegador.
- **Solo la app puede abrir el CDP desde una página**: `--remote-allow-origins` lista los orígenes de la app (Vite en desarrollo, `http://tauri.localhost` en Windows, `tauri://localhost` en macOS). Una web cualquiera abierta en otro navegador no se puede conectar. Los procesos locales (el MCP) sí, como siempre con el CDP.
- **Claude lo maneja con el MCP de Playwright, que trae todo Claude de Lenz "dormido"**: al crear una sesión de Claude Code, el daemon le suma `--mcp-config <datos>/browsers/lenz-mcp.json`, que abre `lenz-daemon --browser-mcp` (`browser_mcp.rs`). Ese intermediario pide el puerto del navegador de su sesión (`browser-<sesión>`, sin abrirlo), arranca Playwright (`npx @playwright/mcp@latest --cdp-endpoint …`) y, antes de cada `tools/call`, pide que el navegador esté abierto (`SessionBrowser { start: true }`). La primera vez el daemon lo abre y avisa con `Event::BrowserOpened`: la app pone el nodo a la derecha de esa terminal, conectado. Así un Claude abre su navegador cuando lo necesita, sin crear nada antes. El puerto de cada navegador es fijo mientras vive el daemon, para que el MCP lo siga encontrando si se cierra y se vuelve a abrir. El botón del dock crea una terminal de Claude y su navegador (el de esa sesión) a la vez.
- **La UI ve la página por CDP directo** (`src/browser/`): una conexión WebSocket al navegador, sesiones _flatten_ por pestaña, `Page.startScreencast` (JPEG) para la pestaña activa e `Input.dispatch*` para el mouse y el teclado cuando el usuario toma el control. Sigue sola a las pestañas nuevas que abre el agente. No pasa por el daemon ni por Tauri: los cuadros son grandes y el WebSocket local es lo más directo. El proceso sí es del daemon (regla 1): la UI no abre ni cierra navegadores, se los pide.
- **Protocolo 28**: `StartBrowser { id }` → `Browser(BrowserInfo)` (idempotente: si ya está abierto, da el mismo), `SessionBrowser { session, start }`, `SetBrowserControl`, `BrowserActivity`, `OpenUrl`, `StopBrowser { id, forget }`, `SessionTask` (`lenz task`) y los eventos `BrowserOpened`, `BrowserBlocked` y `BrowserActivity`. Sube también `MIN_DAEMON_PROTOCOL`: un daemon viejo no los entiende. Se atienden en un hilo aparte (abrir espera al puerto).
- **El MCP también queda registrado en cada cuenta de Claude** (ámbito de usuario, con `claude mcp add --scope user` al arrancar el daemon): así lo trae cualquier `claude`, también el que el usuario escribe en una shell de Lenz. Fuera de Lenz (sin `LENZ_SESSION_ID`) responde sin herramientas. Si el registro falla, el daemon sigue sumando `--mcp-config` a los Claude que abre.
- **Qué hace el agente, a la vista**: antes de cada `tools/call`, el MCP manda `BrowserActivity` (herramienta, elemento y texto) y, en las acciones que cambian la página (clic, escribir…), espera 650 ms para que se alcance a leer el aviso. La UI lo muestra en la barra de abajo del navegador y lo guarda en la bitácora con una miniatura. Un script inyectado en cada página (`Runtime.addBinding`) avisa dónde está el puntero y qué elemento se tocó: así se dibuja el cursor de Claude.
- **Tomar el control pausa al agente**: `SetBrowserControl` marca el navegador; mientras, `SessionBrowser { start: true }` responde un error que le pide al agente esperar, y la app muestra que quiso usarlo (`Event::BrowserBlocked`).
- La consola y la red de la página (`Runtime.consoleAPICalled`, `Network.*`) se ven en el nodo; buscar usa `window.find`, el zoom `document.documentElement.style.zoom`, y "Abrir en tu navegador" pide `OpenUrl` al daemon.
- Borrar el nodo cierra el navegador y borra su perfil. Al apagarse el daemon se cierran todos; el perfil queda y el nodo lo vuelve a abrir al verse.

## Consecuencias

- Hace falta Edge o Chrome (en Windows siempre está Edge) y Node (`npx`) para que Claude use el navegador; sin Node, el nodo se ve y se usa a mano, pero el MCP de Claude falla.
- Un Claude abierto antes de este cambio no trae el MCP: hay que abrirlo de nuevo (reanudar la conversación sirve). Una acción que ya empezó cuando el usuario toma el control termina igual.
- Las herramientas del MCP ocupan contexto en todo Claude de Lenz, aunque no use el navegador.
- La página que se abre en el navegador puede intentar manipular al agente (prompt injection): el perfil está aparte, sin las cuentas del usuario, y Claude pide permiso para cada herramienta del MCP salvo que el usuario lo permita siempre.
- Si el daemon se reinicia, el navegador vuelve con otro puerto: un Claude que ya corría sigue apuntando al viejo hasta reanudarse.
