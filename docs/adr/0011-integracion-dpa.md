# ADR 0011 — Integración DPA (tickets de BCM en el Tablero)

- **Estado:** aceptada
- **Fecha:** 2026-12-09

## Contexto

El equipo Data & DPA trabaja sus tickets en BCM (TeamDesk), en la base **98402 — 🤖 Belltech Data & DPA**, tabla `Ticket` (id 1554496). La idea es verlos en el Tablero de Lenz sin cambiar de herramienta. Cada analista tiene su token bearer de BCM. Decisiones del usuario:

- **Solo lectura.** Lenz hace únicamente GET: nunca crea, cambia ni borra tickets.
- **Una sola base.** No hay selector de bases. La sección de Ajustes se llama «Integración DPA».
- **Columnas automáticas.** Hay una columna por cada estado de BCM, con su mismo nombre. No hay mapeo de estados a mano ni columna Lab: Lab es del Tablero de tareas, donde viene de fábrica como primera columna, en lila.

## Decisión

- **El daemon hace la consulta** (`dpa.rs`, `Request::DpaTickets { token }`): `GET https://belltech.teamdesk.net/secure/api/v2/98402/Ticket/select.json` con `Authorization: Bearer`. Pide pocas columnas (`TICKET ID`, `RESUMEN`, `DETALLE`, `ESTADO`, `CLIENTE`, `CREACIÓN`). La tarjeta muestra el resumen (hasta dos líneas, con «…»), el cliente y la antigüedad; el `TICKET ID` solo la identifica. Al hacer clic se abre el detalle en un modal: estado, resumen completo, `DETALLE` y las acciones. El daemon pasa `DETALLE` a texto plano: la UI nunca recibe HTML. No hay enlace para abrir el ticket en BCM. Además, filtra `[RESPONSABLE] = User()`, que en TeamDesk es el dueño del token. Así cada uno ve los suyos. Trae solo lo abierto: sin `Cerrado` ni `Cancelado`. Pide páginas de 500, con un máximo de 4. Se atiende en una tarea propia para no frenar las terminales.
- **El token** se guarda en los ajustes de la app (`dpaToken`, como el resto de las preferencias) y se manda en cada pedido. El daemon no lo guarda ni lo escribe en el log.
- **Errores con forma** (`DpaError`: `auth`, `network`, `api`), para que la UI los explique en el idioma del usuario.
- **Columnas** (`dpa/dpa-model.ts`):
  - Hay una por estado; los estados escritos distinto («abierto», «Abierto ») se juntan.
  - El orden sigue el flujo que se conoce de la tabla (Abierto, Investigando, Trabajo En Proceso, Pendiente Por Cliente) y después los demás por nombre.
- **Dependencias nuevas en el daemon:** `reqwest` 0.13 (`rustls-no-provider`) y `rustls` 0.23 con `ring`. Son las mismas versiones que ya traía el actualizador de Tauri, así que no entra otra pila HTTP y en Windows no hace falta cmake ni nasm (los pediría `aws-lc-rs`).
- **Protocolo 24.** `MIN_DAEMON_PROTOCOL` también sube a 24, por la misma razón que en los ADR 0009 y 0010: un daemon viejo no entiende el pedido nuevo.
- **Lab en el Tablero de tareas:** es la primera columna de fábrica (ícono de matraz, en lila). Los tableros guardados antes la reciben una vez (`boardLabAdded`); si el usuario la quita, no vuelve. Una tarea sin columna va a la primera columna que no es de laboratorio, nunca a Lab.

- **Trabajar un ticket con un agente o verlo en el lienzo**, como una tarea. La primera vez, el ticket se vuelve una tarea del lienzo del proyecto activo (`TaskNodeData.dpa` = su `TICKET ID`). Su título es el resumen y va en la primera columna de trabajo. Las veces siguientes se reusa esa tarea. El lanzamiento es el mismo del Tablero (`launchWork`, `WorkDialog`). En BCM no se toca nada.

## Consecuencias

- Es la primera vez que el daemon sale a internet. Solo lo hace cuando la UI pide los tickets: al entrar al Tablero de DATA&DPA y después cada 5, 15 o 60 minutos, o solo a mano.
- Si la tabla cambia de nombre de columnas o de estados, se cambia `dpa.rs` o el orden en `dpa-model.ts`. Un estado nuevo aparece solo como columna, sin tocar código.
- Filtrar por `User()` no es seguridad: BCM sigue entregando lo que el rol del token puede ver. Para Lenz es una comodidad, no un control de acceso.
