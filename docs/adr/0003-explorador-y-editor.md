# ADR 0003 — Explorador de archivos y editor en la vista Terminal

- **Estado:** aceptada
- **Fecha:** 2026-11-18

## Contexto

Mientras un agente trabaja hace falta ver y retocar los archivos del proyecto sin salir de Lenz: abrir lo que el agente acaba de cambiar, mencionarle un archivo (`@ruta`) y ver un Markdown o una imagen. La rama de Francis (`francis-terminal-chat`) ya tenía un explorador y un editor; se traen a la vista Terminal con los arreglos que salieron en la revisión.

## Decisión

- **El disco lo maneja el daemon** (`crates/lenz-daemon/src/files.rs`), no la UI ni el backend de Tauri. Protocolo v8: `ListDir`, `ReadFile`, `WriteFile`, `FileModified` y `ReadImage`, con las respuestas `DirEntries`, `File`, `Modified`, `FileChanged` y `Bytes`.
- **Las peticiones de archivos corren en `spawn_blocking`**, fuera del bucle de cada cliente, para que leer un archivo grande no congele la entrada de las terminales. El cliente de Tauri ya admite respuestas fuera de orden (las empareja por `id`).
- **Guardar no pisa cambios ajenos:** si el archivo cambió en disco desde que se leyó, el daemon responde `FileChanged` y la UI pregunta qué hacer. Otros errores (permisos, disco) se muestran como error, no como conflicto.
- **Escritura atómica** (temporal + renombrar) que conserva los permisos del original y sigue los enlaces simbólicos. Un archivo de solo lectura no se guarda.
- **Las imágenes de la vista previa tienen un tope de 12 MB**, por debajo del frame máximo del protocolo (16 MB): un frame más grande no se puede mandar y corta la conexión.
- La carpeta abierta, el tamaño de letra, el ajuste de línea y la vista del Markdown se guardan en los **ajustes del daemon**, no en `localStorage`.

### Dependencias nuevas

| Dependencia                                                                                         | Para qué                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `codemirror`, `@codemirror/{state,view,commands,language,language-data,search}`, `@lezer/highlight` | El editor: resaltado por lenguaje (cargado a demanda), deshacer por archivo, buscar y reemplazar. CodeMirror 6 es modular y liviano frente a Monaco, y funciona igual en el webview de Windows y de macOS. |
| `@replit/codemirror-indentation-markers`                                                            | Guías de indentación en el editor.                                                                                                                                                                         |
| `marked`                                                                                            | Vista previa de Markdown.                                                                                                                                                                                  |
| `dompurify`                                                                                         | Limpia el HTML del Markdown antes de insertarlo (un README puede traer `<script>` o `onerror`).                                                                                                            |
| `@tauri-apps/plugin-dialog` / `tauri-plugin-dialog`                                                 | El diálogo del sistema para "Abrir carpeta". Permiso: solo `dialog:allow-open`.                                                                                                                            |
| `@xterm/addon-search`                                                                               | Búsqueda dentro de la terminal (fase 1 de la integración).                                                                                                                                                 |

## Consecuencias

- Subir a `PROTOCOL_VERSION` 8 reinicia el daemon una vez: las terminales abiertas en ese momento se cierran.
- La UI puede leer y escribir cualquier ruta absoluta a través del daemon, igual que las terminales que ya lanza. Si más adelante hace falta limitarlo a la carpeta del proyecto, el lugar es `files.rs`.
- Al guardar se rompen los enlaces duros (el renombrado crea un archivo nuevo). Es raro en un proyecto de código; si molesta, se puede escribir en el mismo archivo cuando tenga más de un enlace.
