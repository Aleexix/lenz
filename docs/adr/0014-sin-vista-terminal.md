# ADR 0014 — Se quita la vista Terminal y la mascota

- **Estado:** aceptada
- **Fecha:** 2026-12-23

## Contexto

Con la vista Chat (ADR 0013), la vista Terminal repetía lo que ya hace el lienzo: las terminales viven como nodos, y el explorador, el editor y el panel de git ya están en el lienzo. El usuario prefirió quedarse con Chat y Lienzo, y quitar también la mascota.

## Decisión

- **Vistas:** Chat (Mod+1), Lienzo (Mod+2), Notas (Mod+3) y Tablero (Mod+4). La vista al entrar por defecto es Chat; una guardada como `terminal` pasa a la de por defecto.
- **Se borra** la vista Terminal (pestañas, grupos, vista dividida, su búsqueda y su vista guardada por proyecto) y la mascota con su ajuste. `workspace-store` queda con la vista, el agente de cada sesión, el proyecto de las sesiones sin carpeta y las sesiones del Chat.
- **Las terminales del Chat no tienen nodo** en el lienzo (`chatOnly`) hasta que se pulsa "Ver en el lienzo": entonces se suma su nodo y se abre ampliado. El lienzo no suma terminales nuevas hasta leer del daemon cuáles son del Chat.
- Lo que la vista Terminal hacía de paso se mueve: olvidar lo de las sesiones que ya no existen va en `App.tsx`; "¿lo estás mirando?" (avisos) cuenta en el lienzo la terminal ampliada y en el Chat la conversación abierta.

## Consecuencias

- Las filas de la tabla `workspace` con la vista guardada de cada proyecto quedan sin usar (no molestan).
- Quedan textos de la vista Terminal en `i18n` que ya no se usan; se pueden ir quitando.
