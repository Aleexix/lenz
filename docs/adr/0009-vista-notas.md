# ADR 0009 — Vista Notas: bóveda de Markdown vigilada por el daemon

- **Estado:** aceptada
- **Fecha:** 2026-11-26

## Contexto

El usuario quiere dejar de usar Obsidian y tener sus notas dentro de Lenz, en una tercera vista (Terminal | Lienzo | Notas). Las condiciones:

- Una sola carpeta de notas (bóveda) para todo Lenz, no una por proyecto.
- Las notas son archivos `.md` comunes, compatibles con Obsidian: se puede abrir la misma carpeta en los dos.
- Si un `.md` cambia desde afuera (Obsidian, un agente, otro editor), Lenz lo recarga. Si la nota tiene cambios sin guardar, no se pisan: se avisa.
- Borrar manda a la papelera, no borra para siempre.
- La PC del usuario anda justa de memoria: nada de recorrer el disco cada pocos segundos.

El explorador de la vista Terminal se entera de los cambios preguntando cada 2,5 s (`AUTO_REFRESH_MS`); para una bóveda entera eso sería recorrer cientos de archivos sin parar.

## Decisión

- **Archivos, no base de datos.** Las notas viven solo en disco, en la carpeta elegida. SQLite no guarda notas; en los ajustes del daemon quedan la ruta de la bóveda (`notesVault`) y las pestañas abiertas (`notesTabs`, `notesActive`).
- **El daemon vigila la bóveda** con el crate `notify` (ReadDirectoryChangesW en Windows, FSEvents en macOS; `default-features = false` + `macos_fsevent`). Agrupa los avisos 250 ms y manda `Event::NotesChanged { vault, paths }` a todos los clientes, con rutas relativas y `/`. Se ignora lo oculto (`.obsidian`, `.git`, `.trash`) y los temporales `.lenz-tmp` del guardado atómico. Hay un solo vigilante (`Daemon::notes`); `Request::WatchNotes` lo cambia o lo apaga y no hace nada si ya vigila esa bóveda, así la UI lo pide cada vez que relee el árbol y se recupera sola si el daemon se reinició.
- **El árbol** sale de `Request::ListNotes`: la bóveda entera de una vez (notas `.md` y carpetas), con tope de 20 000 entradas y 32 niveles, sin seguir enlaces a carpetas.
- **Leer y guardar** usan lo que ya existía (`ReadFile`, `WriteFile` con `expected_modified`). La UI guarda sola 700 ms después de la última tecla, al cambiar de pestaña y al cerrar. Si el disco cambió mientras había cambios sin guardar, aparece el aviso con "Usar la del disco" / "Quedarme con la mía".
- **Crear, renombrar y borrar** son pedidos genéricos del daemon (`CreateEntry`, `RenameEntry`, `TrashEntry`, en `files.rs`), que nunca pisan algo que ya existe. Borrar usa el crate `trash`: Papelera de reciclaje en Windows y la Papelera de macOS (con `NSFileManager`, no el Finder, para que el daemon no pida permiso para controlar el Finder).
- **Protocolo 20.** Los pedidos nuevos no los entiende un daemon viejo (cortaría la conexión al no poder leerlos), así que `MIN_DAEMON_PROTOCOL` también sube a 20.

## Consecuencias

- Los cambios hechos en Obsidian o por un agente aparecen al instante sin sondear el disco. Si el sistema pierde un aviso (p. ej. una carpeta de red), se relee al volver a la ventana.
- Dependencias nuevas: `notify` (vigilar) y `trash` (papelera). Las dos son las de uso común en Rust y no agregan procesos.
- Al actualizar a esta versión, un daemon de protocolo 19 se reinicia aunque tenga terminales abiertas: vuelven dormidas (ADR 0008).
- Una nota que se mueve o renombra desde afuera se ve como borrada: la pestaña avisa y deja cerrarla o guardarla de nuevo.
- Los enlaces `[[nota]]`, los backlinks y la búsqueda rápida (fase 2) y el grafo (fase 3) se apoyan en esta misma lista y en el mismo evento.

## Ajustes posteriores

- **Buscar en el texto (protocolo 22, `SearchNotes`).** El buscador rápido (Mod+O) muestra, debajo de los nombres, las notas que tienen lo escrito dentro de su texto. Busca el daemon (`notes::search`): sin distinguir mayúsculas, desde 2 letras, hasta 3 coincidencias por nota y 60 en total, salteando las notas de más de 2 MB. Es un pedido nuevo que un daemon viejo no entiende, así que `MIN_DAEMON_PROTOCOL` sube a 22.
- **Rutas al crear, renombrar o borrar.** El daemon rechaza rutas con `..` y nunca mueve ni manda a la papelera una raíz, una carpeta de primer nivel ni la carpeta del usuario (o una que la contenga). No se limita a la bóveda porque esos mismos pedidos los usan las skills (`~/.claude/skills`).
- **Avisos de cambios.** Si solo cambió el contenido de notas conocidas (el guardado automático), la UI relee sus enlaces sin volver a listar la bóveda; si alguna es nueva o se borró, sí la relee. Con el orden por fecha, el árbol se refresca una vez, un momento después.
- **La carpeta ya no se elige (2026-12-23).** Lenz usa siempre `C:\Lenz\Notas` en Windows (en la raíz del disco del usuario; si no se puede crear ahí, `~\Lenz\Notas`) y `~/Lenz/Notas` en macOS (`Lenz-dev` en desarrollo) y la crea la primera vez que se abre la vista Notas (`ensureNotesVault` en `ipc.ts`, con `CreateEntry` del daemon). Si `notesVault` apuntaba a otra carpeta, se reemplaza y se vacían las pestañas; esas notas no se mueven ni se borran. Ajustes › Notas solo muestra la ruta. Sin cambio de protocolo.
