# CLAUDE.md — Guía para agentes que trabajan en Lenz

Lenz es una app de escritorio (Tauri 2 + React) para orquestar agentes de IA de CLI sobre un lienzo infinito. Las terminales viven en un **daemon** aparte y sobreviven al cierre de la app.

- Arquitectura completa y el porqué de cada decisión: [`ARQUITECTURA.md`](ARQUITECTURA.md). Léelo antes de cambios grandes.
- Plataformas: **Windows y macOS**. Todo cambio debe funcionar en ambas.
- Estado: **fases 1 (daemon + terminal) y 2 (lienzo) hechas**; la **3 (agentes)** va a medias: perfiles, lanzamiento de agentes y squads ya están, los estados por hooks ya están para Claude Code (ver `docs/adr/0004-estado-de-agentes-por-hooks.md`). Las vistas son Chat, Lienzo, Notas y Tablero; la vista Terminal y la mascota se quitaron (ADR 0014): las terminales viven en el lienzo y el explorador, el editor y git, en sus paneles. Ver la hoja de ruta en `ARQUITECTURA.md` §18.

---

## Mapa: ¿dónde va cada cosa?

| Si vas a tocar…                                            | Va en…                                                                              |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Procesos, PTYs, sesiones de terminal, scrollback, nombres  | `crates/lenz-daemon/src/pty.rs`, `session.rs`                                       |
| PATH del usuario en macOS (app abierta desde Finder)       | `crates/lenz-daemon/src/shell_path.rs`                                              |
| Base de datos, migraciones                                 | `crates/lenz-daemon/src/storage.rs`, `crates/lenz-daemon/migrations/`               |
| Archivos del explorador y editor (leer, guardar, imágenes) | `crates/lenz-daemon/src/files.rs`                                                   |
| Bóveda de notas: listar, vigilar, enlaces (ADR 0009, 0010) | `crates/lenz-daemon/src/notes.rs`                                                   |
| Imágenes pegadas en una terminal                           | `crates/lenz-daemon/src/paste.rs`                                                   |
| Límites del plan de Claude (línea de estado)               | `crates/lenz-daemon/src/claude_limits.rs`                                           |
| Cuentas de Claude Code (`~/.claude`, `~/.claude-trabajo`…) | `crates/lenz-daemon/src/claude_accounts.rs`                                         |
| Uso de tokens de los agentes                               | `crates/lenz-daemon/src/usage.rs`                                                   |
| Estado de los agentes por hooks                            | `crates/lenz-daemon/src/hooks.rs`, `src/terminal/tab-status.ts`                     |
| Plan del agente → checks de su tarea (ADR 0012)            | `plan_cli.rs` (`lenz plan`), `hooks.rs`, `src/canvas/agent-plan.ts`                 |
| Qué agente corre en una terminal (por sus procesos)        | `crates/lenz-daemon/src/agent_detect.rs` (ADR 0007)                                 |
| Servidor del pipe/socket del daemon                        | `crates/lenz-daemon/src/ipc.rs`                                                     |
| **Mensajes app ↔ daemon** (`Request`, `Response`, `Event`) | `crates/lenz-protocol/src/lib.rs`                                                   |
| Frames, conexión cliente, rutas y nombre del pipe/socket   | `crates/lenz-protocol/src/frame.rs`, `transport.rs`, `paths.rs`                     |
| Test de punta a punta del daemon                           | `crates/lenz-daemon/tests/e2e.rs`                                                   |
| Formato binario de eventos de terminal hacia la UI         | `daemon_client.rs` (Rust) ↔ `src/terminal/terminal-events.ts` (TS)                  |
| Empaquetado del daemon como sidecar (release)              | `scripts/prepare-sidecar.mjs`, `src-tauri/tauri.release.conf.json`                  |
| Comandos Tauri que llama la UI                             | `apps/desktop/src-tauri/src/commands.rs`                                            |
| Conexión, arranque y reconexión al daemon                  | `apps/desktop/src-tauri/src/daemon_client.rs`                                       |
| Ventanas, permisos, bundle, íconos                         | `apps/desktop/src-tauri/tauri.conf.json`, `capabilities/`                           |
| Lienzo, tipos de nodo                                      | `apps/desktop/src/canvas/`                                                          |
| Wrapper de xterm.js y sus extras (portapapeles, avisos)    | `apps/desktop/src/terminal/TerminalView.tsx`, `terminal-extras.ts`                  |
| Explorador y editor de archivos (UI)                       | `apps/desktop/src/explorer/`, `src/stores/explorer-store.ts`                        |
| Vista Chat: conversaciones de Claude Code (ADR 0013)       | `crates/lenz-daemon/src/chat.rs`, `src/chat/`, `src/stores/chat-store.ts`           |
| Navegador del agente: nodo, CDP y MCP (ADR 0015)           | `crates/lenz-daemon/src/browser.rs`, `src/browser/`, `canvas/nodes/BrowserNode.tsx` |
| Vista Notas (árbol, pestañas y editor de notas)            | `apps/desktop/src/notes/`, `src/stores/notes-store.ts`                              |
| Proyectos (rail, ícono y color, cambio de proyecto)        | `apps/desktop/src/projects/`                                                        |
| Vista Tablero (Kanban de las tareas del lienzo)            | `apps/desktop/src/board/`, `settings.boardColumns`, `TaskNodeData.status`           |
| Integración DPA: tickets de BCM en el Tablero (ADR 0011)   | `crates/lenz-daemon/src/dpa.rs`, `src/dpa/`, `settings/sections/DpaSection.tsx`     |
| Estado de git del explorador                               | `crates/lenz-daemon/src/git.rs`, `src/explorer/git-index.ts`                        |
| Panel de git (commit, push, mensaje con IA)                | `git.rs`, `commit_message.rs`, `src/git/`, `src/stores/git-store.ts`                |
| Reanudar conversaciones de Claude (pestañas dormidas)      | `ipc.rs`, `storage.rs`, `src/terminal/ResumeCard.tsx` (ADR 0005)                    |
| Perfiles de agentes, avisos del sistema y sonido           | `apps/desktop/src/agents/`                                                          |
| Ajustes y proveedores (UI)                                 | `apps/desktop/src/settings/` (formato en `settings/persistence.ts`)                 |
| Textos en español e inglés                                 | `apps/desktop/src/i18n/` (`es.ts` manda la forma, `en.ts` la sigue)                 |
| Atajos de teclado configurables                            | `apps/desktop/src/lib/shortcuts.ts`                                                 |
| Componentes base y avisos cortos (toast)                   | `apps/desktop/src/components/ui/`, `src/stores/toast-store.ts`                      |
| Stores Zustand                                             | `apps/desktop/src/stores/`                                                          |
| Llamadas a Tauri desde la UI                               | `apps/desktop/src/lib/ipc.ts`                                                       |
| Colores, fuentes, tokens de diseño                         | `apps/desktop/src/styles.css` (`@theme`)                                            |
| Logos y assets de marca (fuente original)                  | `lenz-brand/` (no se edita; se copia desde aquí)                                    |
| CI y releases                                              | `.github/workflows/`                                                                |
| Actualizador de la app (aviso, Ajustes › Acerca de)        | `src/app/AppUpdateNotice.tsx`, `src/stores/update-store.ts`                         |
| Novedades de cada versión (las ve el usuario)              | `CHANGELOG.md`, `src/app/release-notes.ts`, `scripts/release-notes.mjs`             |
| Bienvenida de la primera vez (animación y configuración)   | `apps/desktop/src/welcome/`, `settings.welcomed`                                    |
| Decisiones de arquitectura                                 | `docs/adr/NNNN-titulo.md`                                                           |
| Ideas próximas por validar                                 | `IDEAS.md` (se agregan ahí cuando el usuario las propone)                           |

---

## Reglas de arquitectura (no negociables)

1. **El daemon es la fuente de la verdad.** Procesos, pantallas, layout del lienzo y datos persistentes viven en `lenz-daemon`. La UI y el backend de Tauri **nunca** crean PTYs ni escriben en SQLite directamente.
2. **El backend de Tauri es un traductor delgado.** Recibe comandos de la UI y los reenvía al daemon. No mete lógica de negocio.
3. **La UI no llama a Tauri suelto.** Toda llamada (`invoke`, plugins, ventana) pasa por `src/lib/ipc.ts`.
4. **Zustand es una copia.** Guarda estado de UI (selección, zoom, foco) y un reflejo del estado del daemon actualizado por eventos. Nunca lo trates como fuente de la verdad del dominio.
5. **Salida de terminal = binario por `tauri::ipc::Channel`**, agrupada cada ~16 ms. Nunca uses eventos JSON genéricos para eso.
6. **Estado de agentes por hooks o salida estructurada.** No parsees la salida de la terminal con regex salvo como último recurso documentado.
7. **Git por CLI.** Invoca `git` desde el daemon; no agregues `git2`/`libgit2`.
8. **Rendimiento del lienzo:** xterm.js con WebGL solo en nodos visibles y con zoom suficiente (pool de ~8). El resto muestra una vista previa en `<pre>`. Dentro de una terminal usa las clases `nodrag nowheel nopan`.

### Cambiar el contrato app ↔ daemon

`crates/lenz-protocol` es el contrato entre el frente Rust y el frente UI:

- Si cambias un mensaje, **sube `PROTOCOL_VERSION`**.
- Actualiza a la vez el daemon (`ipc.rs`) y el cliente (`daemon_client.rs`).
- Actualiza a mano los tipos espejo en `src/lib/ipc.ts`.
- Menciónalo explícitamente en el PR.

---

## Comandos

Desde la raíz:

| Comando            | Qué hace                                     |
| ------------------ | -------------------------------------------- |
| `pnpm install`     | Instala dependencias JS                      |
| `pnpm dev`         | Compila el daemon y levanta la app Tauri     |
| `pnpm dev:web`     | Solo el frontend en el navegador (sin Tauri) |
| `pnpm daemon:stop` | Apaga el daemon que esté corriendo           |
| `pnpm build`       | Build de producción (con el daemon sidecar)  |
| `pnpm lint`        | Biome + clippy                               |
| `pnpm format`      | Biome + rustfmt                              |
| `pnpm typecheck`   | TypeScript                                   |
| `pnpm test`        | Vitest + `cargo test`                        |

Antes de dar una tarea por terminada, corre `pnpm lint`, `pnpm typecheck` y `pnpm test`.

Requisitos locales: Rust estable, Node 22+, pnpm (vía `corepack enable`). En Windows, Visual Studio Build Tools (C++).

---

## Convenciones

- **Idioma:** el código (identificadores, nombres de archivo) va en inglés. Los textos visibles al usuario y la documentación van en español. Los commits van en español con Conventional Commits (`feat: …`, `fix: …`, `chore: …`).
- **Vocabulario de producto:** un _squad_ es un equipo de agentes. Ver `lenz-brand/BRAND.md`.
- **TypeScript:** `strict`, sin `any`. Componentes en `PascalCase.tsx` y utilidades en `kebab-case.ts`. Organización por _feature_, no por tipo de archivo.
- **Rust:** `thiserror` en librerías, `anyhow` en binarios, `tracing` para logs (nunca `println!`). `cargo clippy -- -D warnings` debe pasar.
- **Atajos de teclado:** usa `Mod` (Cmd en macOS, Ctrl en Windows), nunca `Ctrl` fijo.
- **Rutas del sistema:** nada de rutas hardcodeadas con `/` o `\`. Usa `std::path` / `dirs` en Rust.
- **Dependencias nuevas:** justifícalas en el PR. Si es una decisión de arquitectura, agrega un ADR en `docs/adr/`.
- **Textos visibles:** siempre en `src/i18n/` (español e inglés), nunca escritos dentro del componente.
- **Preferencias del usuario:** se guardan en los ajustes del daemon (`settings/persistence.ts`), no en `localStorage`.
- **Animaciones:** respeta `prefers-reduced-motion`.

### Arte ASCII

Las piezas propias están en `apps/desktop/src/ascii/art/` (la primera es `shark.txt`, el tiburón de la bienvenida, sacado del isotipo de `lenz-brand/`). El océano del inicio es aparte: un componente vendorizado en `src/vendor/ascii-ocean/`. Para agregar otra:

- Guárdala en `apps/desktop/src/ascii/art/*.txt` e impórtala con `?raw`. Nunca como strings dentro del código.
- Renderízala en un `<pre>` con Geist Mono y `aria-hidden`.
- Usa solo caracteres que Geist Mono soporte: caja `┌─┐│└┘╭╮╯╰`, bloques `░▒▓█▀▄`.

---

## Archivos que NO se editan a mano

- `apps/desktop/src-tauri/gen/`: generado por Tauri.
- `apps/desktop/src-tauri/binaries/`: binario del daemon copiado en el build.
- `lenz-brand/`: assets de marca originales.
- `pnpm-lock.yaml`, `Cargo.lock`: solo cambian con el gestor de paquetes.

---

## Publicar una versión

El código es privado; los instaladores salen públicos en **`Aleexix/lenz-releases`**. Ese repo también tiene la página de descarga en GitHub Pages: https://aleexix.github.io/lenz-releases. Detalle en `ARQUITECTURA.md` §15.

1. Escribe las novedades en `CHANGELOG.md` (sección `## X.Y.Z`, con grupos `### Nuevo` / `### Mejoras` / `### Arreglos` y viñetas cortas para el usuario). Sin esa sección el release falla.
2. Sube `version` en `apps/desktop/src-tauri/tauri.conf.json` (y en `apps/desktop/package.json`) y haz commit.
3. `git tag vX.Y.Z && git push origin vX.Y.Z`. El tag tiene que ser igual a la versión: si no, el workflow falla.
4. `release.yml` compila Windows (NSIS) y macOS (dmg universal), sube a `lenz-releases` los instaladores, `Lenz-windows.exe`, `Lenz-macos.dmg` y `latest.json`, y publica el release cuando terminan las dos plataformas.
5. Las apps instaladas ven la versión nueva al abrir y avisan abajo a la derecha ("Actualizar y reiniciar"), con las novedades (salen del texto del release, que es la sección del CHANGELOG). Al abrir ya actualizada, la app muestra las de su versión (vienen dentro de la app) y también se ven en Ajustes › Acerca de. En `pnpm dev` no se busca nada.

Lo que usa el workflow (secrets de `Aleexix/lenz`; no se ven ni se necesitan en local):

- `RELEASES_TOKEN`: token fine-grained `lenz-releases-ci`, solo con **Contents: read and write** sobre `lenz-releases`. **Vence en noviembre de 2027**; al vencer, los releases fallan hasta renovarlo.
- `TAURI_SIGNING_PRIVATE_KEY` y `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: llave con la que se firman las actualizaciones. La pública está en `tauri.conf.json` (`plugins.updater.pubkey`). La privada la tiene el dueño del repo en `~/.tauri/lenz.key`, con respaldo. **No se cambia**: con otra llave, las apps ya instaladas rechazan las actualizaciones y hay que reinstalar a mano.

Los instaladores no tienen certificados de pago: Windows muestra SmartScreen y macOS pide "Abrir de todas formas" la primera vez (lo explica la página de descarga).

## Cómo funciona el daemon en desarrollo

- La app busca `lenz-daemon(.exe)` **al lado de su propio ejecutable** (`target/debug/` en dev, dentro del bundle en release). Por eso `pnpm dev` compila el daemon primero.
- En Windows la app ejecuta una **copia** del daemon (`target/debug/daemon-run/` en dev, `%LOCALAPPDATA%\Lenz\daemon\` en release), así `cargo build` nunca choca con un daemon corriendo.
- Si el daemon corriendo es de otro build (`build_id` = tamaño + fecha del binario) o de otro `PROTOCOL_VERSION`, la app lo apaga y lanza el nuevo, **salvo** que sea compatible (protocolo ≥ `MIN_DAEMON_PROTOCOL`) y tenga terminales abiertas. En ese caso lo sigue usando y avisa que hay una versión nueva ("Aplicar ahora…"). Para probar un cambio del daemon con terminales abiertas, aplícalo desde ese aviso o con `pnpm daemon:stop`. Al reiniciarse, las terminales vuelven dormidas en su lugar, con su última pantalla (ADR 0008).
- Si un cambio de protocolo no es aditivo (un daemon viejo no lo entendería), sube también `MIN_DAEMON_PROTOCOL`.
- Dev y release no se pisan: en dev el pipe es `lenz-daemon-<usuario>-dev` y los datos van a `Lenz-dev/`.
- Log del daemon: `%LOCALAPPDATA%\Lenz-dev\daemon.log` (Windows) o `~/Library/Application Support/Lenz-dev/daemon.log` (macOS). Nivel con `RUST_LOG`.
- Para probar que una sesión sobrevive, cierra la ventana normalmente. No uses `kill` de Git Bash sobre la app: en Windows puede matar también al daemon.
- ConPTY pide la posición del cursor (`ESC[6n`) al arrancar y bloquea el proceso hasta recibir respuesta: la contesta el daemon (`session.rs`). Las consultas `ESC[6n` no se guardan en el scrollback.

## Pendientes conocidos

- Al reconectar se reproduce el **scrollback crudo** (últimos 2 MB). Para la pantalla exacta haría falta un emulador en el daemon (p. ej. `alacritty_terminal`).
- Cada proyecto tiene su lienzo, guardado entero como un documento JSON en SQLite (tabla `canvas`, `id` = id del proyecto; `"main"` es el de antes de los proyectos, que pasa al primero que se abre). Ver `docs/adr/0002-lienzo-en-sqlite.md`; el formato lo define `apps/desktop/src/canvas/persistence.ts`.
- Los tipos de `src/lib/ipc.ts` se escriben a mano como espejo de `lenz-protocol` (no hay bindings generados).
- **Estados de agentes por hooks**: solo Claude Code. El daemon registra sus hooks en el `settings.json` de cada cuenta de Claude Code (`~/.claude`, `~/.claude-*`) al arrancar (ver ADR 0004). Las notificaciones del sistema salen de esos hooks (te necesita o terminó), de la campana / OSC 9 / OSC 777 y del fin del proceso.
- Git: ya está el panel de git del lienzo (preparar, commit, push y mensaje con IA; ver ADR 0005). Los worktrees (fase 4) y la revisión de diffs (fase 5) todavía no tienen código.
