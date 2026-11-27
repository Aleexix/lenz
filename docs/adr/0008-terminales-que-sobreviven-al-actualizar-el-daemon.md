# ADR 0008 — Terminales que no se pierden al actualizar el daemon

- **Estado:** aceptada
- **Fecha:** 2026-11-26

## Contexto

Las terminales (los PTY y sus procesos) viven en el daemon. La app apagaba y relanzaba el daemon cada vez que su `build_id` o su `PROTOCOL_VERSION` no coincidían con los de la app. Eso pasa al recompilar en desarrollo y al actualizar Lenz. Al apagarse el daemon mueren todos sus procesos. Solo las pestañas con una conversación de Claude volvían, como dormidas (ADR 0005); las shells desaparecían, también del lienzo, con su lugar, su grupo y sus conexiones.

El usuario lo vio así: abrió tres PowerShell en el lienzo, un cambio de protocolo reinició el daemon tres veces y el lienzo quedó vacío. Pidió que no vuelva a pasar.

Que un proceso sobreviva a su daemon exigiría un proceso anfitrión por PTY (al estilo de tmux) al que el daemon nuevo se reconecte. En Windows, ConPTY no deja pasar la consola a otro proceso de forma simple. Es un cambio grande y queda fuera.

## Decisión

### 1. No reiniciar un daemon compatible con terminales abiertas

- `lenz-protocol` define `MIN_DAEMON_PROTOCOL`: la versión más vieja del daemon con la que el cliente sabe hablar. Los cambios aditivos (campos nuevos con `#[serde(default)]`) no la suben; un cambio que un daemon viejo no entienda, sí.
- Si el daemon que corre es de otro build pero de un protocolo entre `MIN_DAEMON_PROTOCOL` y `PROTOCOL_VERSION`, y tiene terminales con proceso vivo, la app **lo sigue usando**. Marca una actualización pendiente (`daemon_update_pending`).
- La versión nueva se aplica sola la próxima vez que la app se conecta y el daemon no tiene terminales vivas. También se puede aplicar al momento desde el aviso ("Aplicar ahora…", comando `restart_daemon`), que antes advierte qué pasará.
- Un daemon incompatible se sigue reiniciando como antes.

### 2. Toda terminal vuelve dormida

- La tabla `resumable_sessions` (migración 0005) guarda **todas** las terminales: la conversación de Claude pasa a ser opcional, y se suman el programa con que se abrió (`command`, JSON) y la última pantalla (`screen`).
- El daemon guarda cada terminal al crearla. Al apagarse de forma ordenada, guarda los últimos 256 KB de su pantalla.
- `SessionInfo.command` (aditivo) viaja a la UI. "Reabrir" lanza ese programa (o la shell por defecto) en la misma carpeta; con conversación de Claude se sigue usando `claude --resume`.
- `Subscribe` sobre una pestaña dormida responde con un `Snapshot` de la pantalla guardada. La UI la muestra quieta detrás de la tarjeta (`TerminalView` con `frozen`: no manda teclas ni tamaño).
- El lienzo ya conservaba los nodos de las pestañas dormidas. Ahora lo son todas, así que una terminal no desaparece del lienzo por reiniciar el daemon.

## Consecuencias

- En desarrollo, un daemon recompilado no se aplica mientras haya terminales abiertas. Hay que usar "Aplicar ahora…" o `pnpm daemon:stop` para probar cambios del daemon.
- Al subir `PROTOCOL_VERSION` hay que decidir si el cambio es aditivo. Si no lo es, hay que subir también `MIN_DAEMON_PROTOCOL`.
- Si el daemon muere de golpe (se cae, o se mata el proceso), las terminales vuelven dormidas pero sin la última pantalla: solo se guarda al apagarse de forma ordenada.
- La primera actualización desde un daemon anterior a este cambio todavía pierde las shells: ese daemon no sabe guardarlas.
- No se guardan las variables de entorno de la terminal (pueden tener claves de un perfil). Al reabrir, un perfil con variables propias arranca sin ellas.
- Protocolo v19 (aditivo sobre v18).
