# ADR 0010 — Enlaces entre notas

- **Estado:** aceptada
- **Fecha:** 2026-11-26

## Contexto

La fase 2 de la vista Notas (ADR 0009) suma lo que hace de Obsidian una red de notas: enlaces `[[nota]]` con autocompletado, arreglar los enlaces al renombrar o mover, un buscador rápido (Mod+O) y, en la fase 3, el grafo (Mod+G). Hubo un panel de enlaces entrantes y salientes, pero el usuario prefirió no tenerlo. Decisiones del usuario: los enlaces se arreglan solos (con un aviso de cuántos cambiaron) y el autocompletado escribe el enlace más corto, como Obsidian por defecto.

Para saber quién enlaza a una nota hay que leer todas. Mandar el texto de toda la bóveda a la UI gastaría memoria que esta PC no tiene.

## Decisión

- **El daemon lee los enlaces** (`notes::links`, `Request::NoteLinks`): por cada nota devuelve sus enlaces salientes (destino como se escribió, si es `[[…]]` o Markdown, la línea y un recorte de esa línea). Nada dentro de bloques ni trozos de código. Se pide entero al abrir la bóveda y, después, solo de las notas que el daemon avisa que cambiaron.
- **La UI los resuelve** (`notes/note-links.ts`), con las reglas de Obsidian: `[[Nombre]]` es la nota con ese nombre (sin distinguir mayúsculas); con carpeta, la que termina en esa ruta; si hay varias, gana la de la misma carpeta y luego la de ruta más corta. El enlace más corto es el nombre, o la ruta si el nombre se repite.
- **Renombrar o mover arregla los enlaces** de las otras notas: solo los que dejarían de llevar a su nota (los demás quedan como se escribieron), conservando `#sección` y `|alias`; los Markdown se recalculan como ruta relativa. Las notas abiertas se cambian en el editor (y se guardan solas); las demás se leen y se guardan por el daemon con la protección de siempre (`expected_modified`): si alguien las cambió en el medio, no se pisan.
- **Editor:** los `[[enlaces]]` se dibujan como enlaces fuera de la línea del cursor; clic los abre y, si la nota no existe, la crea. Al escribir `[[` aparece la lista de notas. Para eso se agrega `@codemirror/autocomplete` como dependencia directa (ya venía con `codemirror`, la misma versión).
- **Arrastrar del árbol** se hace con eventos de puntero, no con el arrastre de HTML: en Windows, Tauri se queda con ese arrastre para soltar archivos del sistema. Soltar sobre una carpeta mueve; sobre el editor, escribe un enlace.
- **Mostrar en el Explorador/Finder** es un comando de Tauri (`reveal_path`), como `open_data_folder`: abre una ventana del sistema, no toca el dominio.
- **Protocolo 21** (`NoteLinks`); `MIN_DAEMON_PROTOCOL` también 21, por la misma razón que en el ADR 0009.

## Consecuencias

- La UI guarda solo los enlaces (destino, línea y un recorte de 160 caracteres), no el texto de las notas.
- Un enlace a una nota que no existe se ve apagado; al abrirlo se crea la nota (en la carpeta de las notas nuevas, o en la del enlace si existe).
- Las notas de más de 2 MB no aportan enlaces al índice.
- **El grafo** (`NoteGraph.tsx`) sale de este mismo índice, sin leer nada más. Se dibuja en un `<canvas>` con una simulación de fuerzas propia (`graph-sim.ts`, sin dependencias): la repulsión solo mira los nodos cercanos (una grilla), así cuesta lo proporcional a la cantidad de notas, y la simulación se detiene sola al acomodarse; después solo se redibuja al moverlo. Con `prefers-reduced-motion` se acomoda de una vez, sin animar.
- Un solo modo de edición: el formato en vivo esconde los `#` de los títulos también en la línea del cursor, salvo que el cursor esté sobre ellos.

## Categorías (protocolo 22)

- Al leer cada nota para sus enlaces, el daemon también lee su categoría: la propiedad `categoria:` (o `categoría:` / `category:`) del frontmatter, como en Obsidian. Va en `NoteLinks.category`, un campo aditivo (`MIN_DAEMON_PROTOCOL` sigue en 21).
- El grafo pinta cada nota con el color de su categoría (ocho tonos suaves, `--graph-cat-*` en `styles.css`); sin categoría, gris. «Ideas» e «ideas» son la misma. Al pasar el mouse, sus enlaces se marcan un poco más y las notas que no son vecinas se apagan.
- **Zonas del grafo.** Se prenden en Ajustes › Notas: 2, 3, 4, 6 o 9 zonas en cuadrícula (`notes/graph-zones.ts`), cada una con nombre y color (ajustes de Lenz, `notesGraph`, por bóveda). Al soltar una nota en una, queda fija ahí (la posición va en los ajustes) y Lenz le escribe `zona: <nombre>` en el frontmatter (`notes/frontmatter.ts`); el daemon la lee como la categoría (`NoteLinks.zone`). Así la nota dice de qué zona es aunque se cierre la app, y una nota con `zona:` pero sin posición guardada se acomoda sola en su cuadrante. Renombrar una zona actualiza la etiqueta de sus notas; soltar una nota (clic derecho) se la quita.
