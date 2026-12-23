# Novedades de Lenz

Cada versión publicada tiene aquí su sección (`## X.Y.Z`). De aquí salen las notas que ve el
usuario: en el aviso de actualización, al abrir Lenz ya actualizado y en Ajustes › Acerca de.
El release falla si la versión del tag no tiene sección. Formato:

- `## X.Y.Z` y, debajo, grupos `### Nuevo`, `### Mejoras` o `### Arreglos` con viñetas `- …`.
- Cada viñeta, una frase corta para el usuario: qué puede hacer ahora, no cómo se programó.

## 0.1.12

### Mejoras

- Busca tickets en el Tablero DPA por título, cliente o código, sin importar mayúsculas ni tildes. Esc borra la búsqueda.

## 0.1.11

### Nuevo

- Integración DPA: pega tu token de BCM en Ajustes y ve tus tickets abiertos de DATA&DPA en el Tablero, con una columna por estado. Lenz solo consulta: en BCM no cambia nada.
- Haz clic en un ticket para ver su título completo y su descripción, pásalo a un agente o míralo en el lienzo, igual que una tarea.
- El Tablero de tareas trae la columna Lab primero, para las tareas de laboratorio.

### Mejoras

- Ajustes queda ordenado por categorías: Aplicación, Agentes, Espacio de trabajo, Integraciones e Información.

## 0.1.10

### Arreglos

- En macOS, Lenz encuentra Claude Code y los demás agentes instalados también cuando se abre desde Aplicaciones o el Dock.

## 0.1.9

### Nuevo

- Cambiar el nombre y eliminar archivos y carpetas desde el explorador: con clic derecho o con F2 y Supr (⌘⌫ en macOS). Lo eliminado va a la papelera del sistema, de donde se puede recuperar.

### Arreglos

- En las notas, las casillas de tareas (`- [ ]`) se vuelven a marcar con un clic, y Mod+L pone o marca casillas otra vez.

## 0.1.8

### Nuevo

- Crear archivos y carpetas desde el explorador, como en VS Code: con los botones de arriba o con clic derecho. Escribir `carpeta/archivo.ts` crea también las carpetas del camino.
- Novedades de cada versión: se ven en el aviso de actualización, al abrir Lenz ya actualizado y en Ajustes › Acerca de.

## 0.1.7

### Mejoras

- Los grupos plegados se ven en el minimapa con su color, para ubicarlos de un vistazo.

## 0.1.6

### Nuevo

- Plegar los grupos del lienzo: queda solo una barra con su nombre y cuántos nodos tiene. Un clic la vuelve a abrir.
- Al lanzar un agente desde el tablero se elige con qué cuenta de Claude, si tienes más de una.

### Mejoras

- Al lanzar un agente desde el tablero, el lienzo muestra la tarea y su terminal juntas y conectadas.
- Los grupos del lienzo se ven mejor: borde más marcado y barra del nombre sólida.

## 0.1.5

### Nuevo

- Pasar una tarea del tablero a un agente con un mensaje propio: hacer, revisar, planear o personalizado, y con el modelo que quieras.
- Columnas de laboratorio en el tablero: sus tareas no aparecen en el lienzo.
- Ayuda del tablero (el botón ?) con lo que hace cada ícono y cada acción.
- Subrayar con colores en las notas (Ctrl+Shift+H o Cmd+Shift+H).

### Mejoras

- Las tareas nuevas del tablero quedan solo en el tablero, salvo que pidas ponerlas en el lienzo.
