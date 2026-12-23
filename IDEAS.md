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

### Integración con BCM (TeamDesk)

- **Fecha:** 2026-11-28
- **Estado:** 💡 por validar
- **Área:** lienzo | ajustes | daemon
- **Descripción:** ver en Lenz las tareas de BCM (TeamDesk) asignadas a uno, por su API. Cada persona pega su propio token en Ajustes › Integraciones; quien no tiene token no ve nada de BCM. Las tareas salen en un panel del lienzo y se pueden pasar a una tarea del lienzo o a un agente.
- **Notas:** el daemon hace las llamadas (sin CORS, el token no pasa por la UI) y guarda el token en el llavero del sistema, no en los ajustes. Falta saber el dominio y el id de la app de BCM, la tabla de tareas, los nombres de las columnas (asignado, estado, fecha) y si TI permite usar los tokens desde otra herramienta.

### Orquestación de agentes en el lienzo

- **Fecha:** 2026-11-28
- **Estado:** 💡 por validar
- **Área:** lienzo | agentes | daemon
- **Descripción:** que las conexiones del lienzo pasen trabajo de un agente a otro. Cinco modos: relevos, director (MCP de Lenz), abanico + juez, cola de tareas y escritor ↔ revisor. Opciones animadas: https://claude.ai/artifact/2rmZHJbP5kV5zX3rsfJd17
- **Notas:** todos comparten un motor de flujos en el daemon que escucha el hook `Stop` y lee la última respuesta del `transcript_path`. Empezar por relevos; abanico necesita worktrees (fase 4).

### Navegador que el agente usa y el usuario ve

- **Fecha:** 2026-12-23
- **Estado:** 💡 por validar
- **Área:** agentes | lienzo | chat
- **Descripción:** un panel con un navegador dentro de Lenz (nodo del lienzo y pestaña lateral del Chat) que el agente maneja (navegar, clic, llenar formularios, capturas) mientras el usuario lo ve en vivo y puede tomar el control (un login, un captcha). Sirve para que Claude pruebe la app web que está haciendo y para tareas en páginas reales.
- **Notas:** versión pensada: el daemon abre un Chromium/Edge aparte con su propio perfil y puerto de depuración; a cada sesión de Claude se le conecta un MCP de navegador (p. ej. Playwright MCP) contra ese navegador; el panel muestra la pantalla por el screencast del protocolo de depuración de Chrome. Costo medio-alto (1–2 semanas). Riesgos: instrucciones maliciosas en las páginas (perfil aparte, permisos para acciones sensibles), necesita Edge o Chrome instalado, y Anthropic ya tiene "Claude in Chrome" (lo distinto es verlo junto a la terminal y la tarea). Recomendada como la siguiente grande; empezar por el nodo del lienzo.

### Oficina de agentes

- **Fecha:** 2026-12-23
- **Estado:** 💡 por validar
- **Área:** agentes | squads
- **Descripción:** una vista tipo oficina, propia de Lenz, donde cada agente de un squad es un personaje en su escritorio. Se personalizan los personajes y la oficina, y se ve de un vistazo quién trabaja (escribiendo), quién te necesita (mano levantada), quién terminó (café) y quién falló. Clic en un escritorio abre el chat o la terminal de ese agente.
- **Notas:** debe ser una oficina original (nada de *The Office* / Dunder Mifflin: nombres, personajes ni su look). Los estados ya salen de los hooks; lo caro es el arte (personajes, escritorios, animaciones) y el editor. Empezar chico: escritorios fijos, avatares de una lista, nombre y color, animación por estado, en pixel art o ASCII. Riesgos: que crezca sin fin, rendimiento de las animaciones (pausarlas fuera de la vista, respetar "reducir movimiento") y que quede como decoración (la mascota se quitó por eso). Esperar a que los squads se usen de verdad.
- **Arte (propuesta):** pixel art de 32×32, top-down o 3/4, con la paleta de `lenz-brand/`. Personajes modulares por capas (cuerpo, pelo, ropa, accesorios) sobre la misma grilla de cuadros, así la personalización es combinar capas. Se dibuja en Aseprite (o Pixelorama, gratis) y se exporta como sprite sheet + JSON con las etiquetas de cada animación (idle, escribiendo, mano levantada, café, error). Antes de encargar todo: probar el estilo con un personaje y un escritorio en sus 5 estados.
