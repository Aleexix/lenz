# Novedades de Lenz

Cada versión publicada tiene aquí su sección (`## X.Y.Z`). De aquí salen las notas que ve el
usuario: en el aviso de actualización, al abrir Lenz ya actualizado y en Ajustes › Acerca de.
El release falla si la versión del tag no tiene sección. Formato:

- `## X.Y.Z` y, debajo, grupos `### Nuevo`, `### Mejoras` o `### Arreglos` con viñetas `- …`.
- Cada viñeta, una frase corta para el usuario: qué puede hacer ahora, no cómo se programó.

## 0.1.15

### Nuevo

- Navegador de Claude en el lienzo: cuando le pides algo en una página ("abre BCM", "prueba el login"), Claude abre su propio navegador junto a la terminal y lo ves en vivo.
- Mientras Claude usa la página ves qué va a hacer ("va a hacer clic en «Entrar»"), su cursor y lo que tocó.
- Tomar el control: usa tú la página (por ejemplo, para iniciar sesión) y Claude espera hasta que se la devuelvas.
- Pasos y Consola en el navegador: cada cosa que hizo Claude con una miniatura, y los errores y pedidos de red que fallaron.
- El navegador también aparece al costado del Chat cuando Claude lo abre en esa conversación.
- Buscar en la página (Ctrl+F), zoom y abrir la página en tu navegador de siempre.
- `lenz task`: Claude lee la tarea conectada a su terminal (título, descripción, prioridad, checks y notas conectadas).
- Ajustes › Comandos de Lenz: los comandos que puede usar el agente dentro de Lenz y para qué sirven.

### Mejoras

- Nuevo indicador de carga: un tiburón martillo que nada en el anillo.
- Se quitaron las teclas sueltas del lienzo (T, A, G), que se disparaban al escribir.

## 0.1.14

### Mejoras

- Con una terminal expandida en el lienzo, la barra de abajo sigue a la vista: abre los paneles sin salir de ella.

### Arreglos

- Reanudar una conversación de otra cuenta de Claude (por ejemplo, la de trabajo) ya no abre Claude desde cero: la retoma con su historial.

## 0.1.13

### Nuevo

- Vista Chat: tus conversaciones de Claude Code del proyecto como un chat. Empieza chats nuevos, sigue los que están abiertos y reanuda los anteriores sin abrir una terminal.
- En el chat ves qué está haciendo Claude en cada momento (ejecutando un comando, leyendo un archivo, usando una skill…) y cuánto lleva en eso.
- Responde los permisos de Claude con botones (Permitir, Siempre, Rechazar) y sus preguntas eligiendo una opción.
- Adjunta archivos (también arrastrándolos o pegando una imagen), elige el modelo y la cuenta de Claude, usa los comandos `/` y detén a Claude cuando quieras.
- Escribe mientras Claude trabaja: el mensaje queda en cola y sale cuando termina. Reintenta o edita tu último mensaje.
- Organiza las conversaciones: renómbralas, fíjalas, archívalas y agrúpalas. Busca por título o dentro de los mensajes, y con Ctrl+F dentro de una conversación.
- Las conversaciones que terminaron o te necesitan se marcan en la lista, con un número en la vista Chat y un aviso del sistema.
- El consumo de tu plan de Claude (5 horas y semana) a la vista en el chat.
- El plan de un agente marca los checks de la tarea conectada a su terminal en el lienzo, y la tarea queda en el lienzo aunque se complete.

### Mejoras

- Las notas viven en su propia carpeta de Lenz, sin tener que elegir una.
- El lienzo recuerda qué terminal tenías ampliada en cada proyecto.
- Los avisos al pasar el mouse tienen el estilo de Lenz.
- Se quitaron la vista Terminal y la mascota: las terminales viven en el lienzo, con su explorador, editor y panel de git.

### Arreglos

- Reanudar una conversación de otra cuenta de Claude (p. ej. la de trabajo) ya no abre un Claude vacío.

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
