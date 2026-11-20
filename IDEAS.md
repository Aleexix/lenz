# Ideas próximas

Ideas por validar antes de pasarlas a la hoja de ruta (`ARQUITECTURA.md` §18). Cada idea es una entrada con fecha; cuando se valide o se descarte, se actualiza su estado y se deja una nota corta con el porqué.

**Estados:** 💡 por validar · 🔍 en evaluación · ✅ aprobada (pasa a la hoja de ruta) · ❌ descartada

---

<!-- Plantilla para nuevas ideas:

### Título corto de la idea

- **Fecha:** AAAA-MM-DD
- **Estado:** 💡 por validar
- **Área:** lienzo | terminal | agentes | daemon | ajustes | ...
- **Descripción:** qué es y qué problema resuelve.
- **Notas:** dudas, riesgos, qué hay que validar.

-->

### Nodo de proyecto / archivos en el lienzo

- **Fecha:** 2026-11-19
- **Estado:** 💡 por validar
- **Área:** lienzo
- **Descripción:** llevar el explorador de la vista Terminal al lienzo como un nodo. Versión preferida: un nodo **Proyecto** por carpeta (se abre desde una terminal y toma su carpeta) que muestra la rama y los archivos que cambiaron los agentes, con el árbol detrás de "Ver archivos", vista previa al abrir un archivo y la opción de sacar un archivo al lienzo como contexto de una terminal o tarea. Maquetas: https://claude.ai/artifact/XNnaeaYHutpdRjRFvNgvdu
- **Notas:** se pospone hasta usar la app en el día a día y ver si hace falta. Riesgo: un árbol completo repite la vista Terminal y ocupa mucho lugar en el lienzo. Hoy el explorador tiene una sola carpeta global (`explorerRoot`); en el lienzo cada nodo necesitaría la suya.

### Vista de tablero para los grupos

- **Fecha:** 2026-11-19
- **Estado:** 💡 por validar
- **Área:** lienzo
- **Descripción:** en vez de un nodo de tablero aparte (que duplicaría las tareas), cada grupo (squad) tiene un botón **Lienzo / Tablero** en su barra. En Tablero, las mismas tareas del grupo se acomodan como tarjetas en Por hacer, Haciendo y Hecho; al volver a Lienzo regresan a su lugar. La columna sale de los datos: Por hacer = ningún paso marcado y sin agente trabajando; Haciendo = algún paso marcado o un agente trabajando o esperando; Hecho = todos los pasos marcados. Arrastrar a Hecho marca todos los pasos, a Por hacer los desmarca. Clic en una tarjeta abre la tarea completa. Las tarjetas se mueven solas cuando cambia el estado del agente conectado. Maqueta: https://claude.ai/artifact/U36F7sToVUKqLGfvBASzhf (opciones anteriores: https://claude.ai/artifact/LvCpoF4mKwYRP9UYuXaihT)
- **Notas:** en el guardado solo se agrega `view: "board"` al grupo; no hay tipo de tarea nuevo. Falta decidir el orden de las tarjetas dentro de cada columna y qué pasa con las notas y terminales del grupo en modo Tablero.
