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
