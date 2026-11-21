# CHECKS_CRM.md — Checks del CRM para el agente `render-checker`

Aquí viven los mundos pre-registrados de cada mejora o función nueva del CRM. Una sección por bloque.
Regla: el mundo se escribe ANTES de ejecutar, con el estado real de los datos (incluidos residuos conocidos) y los mundos de fallo.
El agente solo toca datos de prueba, nunca edita código, y se detiene ante cualquier acción destructiva o que gaste dinero.
Antes de medir: confirmar que el `index-*.js` es el nuevo; si no, el mundo es «no medible».
Lo de juicio (se ve bien, es cómodo) lo revisa Samuel.

Formato de cada mundo: `Mundo N — qué se hace → qué se espera → (fallo) qué pasaría si sale mal`. Al correr: `Resultado: OK / DIFIERE / NO MEDIBLE` + una línea.

## Aparcados (bloques ya hechos, sin mundos escritos)
- Alta rápida de clientes (`ac17828`)
- CRM bloque 2 (`d1631a7`): «Otros servicios», piezas del plan apagadas sin propuesta, «Sin panel»
- CRM bloque 3 (`68bf121`): plan de 3 piezas, propuestas viejas con 5 se quedan igual

## Bloques nuevos
### C1a — Leads por páginas y búsqueda en el servidor (Pool y Mis leads) · 2026-11-21 · CHECADO 2026-11-21
Alcance: solo Pool y Mis leads. Deals, Pendientes y Notificaciones son C1b. Sin migración (índice solo si la medición lo pide).
Residuo conocido: la base real tiene pocos leads (menos de 25 por lista), así que el paso de página solo se ve con datos de prueba marcados como tal.
- Mundo 1 — Pool con más de 25 leads → muestra 25, la pestaña dice el total real (no 25) y «Página 1 de N»; Siguiente funciona → (fallo) muestra todos, o el total sale 25.
- Mundo 2 — buscar un teléfono (o correo, empresa, nombre) de un lead que no está en la primera página → aparece; con el cuadro vacío vuelve la lista → (fallo) solo busca dentro de los 25 visibles.
- Mundo 3 — tomar un lead del Pool → pasa a Mis leads, el Pool baja en 1 y el total también, sin pantalla de carga completa → (fallo) lista vacía un instante o recarga total.
- Mundo 4 — vendedor ve solo lo suyo en Mis leads; admin ve los de todos; marketing no ve Pool ni Mis leads → (fallo) un rol ve de más.
- Mundo 5 — Resumen: tarjeta «Leads» (En el Pool / Míos) da los mismos números que antes → (fallo) sale 25 o 0.
- Mundo 6 — cambiar de estado, editar, borrar o reasignar un lead en la página 2 → se queda en la página 2 (o retrocede si queda vacía) → (fallo) salta a la página 1.
- Mundo 7 — el refresco de 20 s y al volver a la pestaña no borra lo que se escribió en el buscador ni cambia de página → (fallo) vuelve a página 1.
- Mundo 8 (solo PGlite, no el agente) — 2,000 leads de mentira: tiempo de la primera página antes y después; si la búsqueda por teléfono/correo tarda, índice aditivo.
  Resultado (2026-11-21, PGlite en memoria, sin red): todos los leads 39 ms y 1,075 KB → página 1 de 25 filas 2.2 ms y 13 KB; total 1 ms; búsqueda de un teléfono 6.8 ms sin índice → NO hace falta índice ni migración. En Supabase real la diferencia es mayor (red).

### C1b — Pendientes por páginas y búsqueda en el servidor · 2026-11-21 · CHECADO 2026-11-21
Alcance: solo Pendientes (tareas). Notificaciones ya tiene tope de 50; Deals queda como está (decisión de Samuel, es un tablero con sumas). Sin migración.
Residuo conocido: la base real tiene pocas tareas (menos de 25), así que el paso de página solo se ve con tareas de prueba marcadas como tal.
- Mundo 1 — más de 25 pendientes → 25 por página, «Página 1 de N», Siguiente funciona → (fallo) salen todos.
- Mundo 2 — buscar una palabra del título o del detalle de una tarea de otra página → aparece; vaciar el buscador vuelve a la lista → (fallo) solo busca en las 25 visibles.
- Mundo 3 — el orden se mantiene: abiertas primero (fecha más próxima arriba, sin fecha al final), luego hechas (la más reciente arriba), también al pasar de página → (fallo) una hecha antes de una abierta.
- Mundo 4 — admin: «Mis pendientes» solo las suyas, «Todos» las de todos (con el nombre); al cambiar de pestaña vuelve a la página 1. Vendedor: solo las suyas → (fallo) ve de más.
- Mundo 5 — marcar hecha / borrar en la página 2 → se queda en la 2 (o retrocede si queda vacía) → (fallo) salta a la 1 o queda una página vacía.
- Mundo 6 — Resumen, tarjeta Tareas (Pendientes / Vencidas) da los mismos números que antes → (fallo) sale 25 o 0.
- Mundo 7 (PGlite, no el agente) — el ORDER BY del servidor da el mismo orden que `sortTasks`: iguales = true (2026-11-21).

### C2 — Borrar pantallas viejas inalcanzables y datos de mentira · 2026-11-21 · CHECADO 2026-11-21
C2a hecho (borrado). C2b = inventario en `C2B_INVENTARIO.md` (nada borrado; espera decisión de Samuel).
- Mundo 1 — `npx tsc -b --force` y `npm test` en verde → (fallo) algo seguía importando lo borrado. Resultado (2026-11-21): tsc sin errores; UI 998/998; server 2681/2681.
- Mundo 2 — todas las opciones del menú abren para cada rol (admin, vendedor, marketing, diseñadora, finanzas, socio, dev, cliente) y la barra de abajo en celular → (fallo) pantalla en blanco o error en una opción. Es el único mundo para el agente.
- Mundo 3 — enviar una propuesta al cliente (`/deals/:id/proposal`) y que el cliente la vea y pida revisión en `/proposals` → (fallo) no abre. No se tocó nada de esto; es de control.

### C3 — El cliente ya no acepta propuestas en la app (retirar `/proposals`) · 2026-11-21 · CHECADO 2026-11-21
Decisión de Samuel: quien tiene portal ya aceptó (el deal está ganado); solo pide cambios, y eso ya existe en Mi proyecto → «Pedir un cambio». Sin migración. `ClientFinance` (Pagos del cliente) se queda: lo alimentan los cobros nuevos.
- Mundo 1 — como cliente, el menú ya no trae «Propuestas»; Resumen, Mi proyecto, Pagos, Notificaciones y Ajustes siguen → (fallo) falta una opción o sobra «Propuestas».
- Mundo 2 — como cliente, abrir `/proposals` escribiendo la dirección → vuelve al inicio, sin pantalla en blanco → (fallo) blanco o error.
- Mundo 3 — como cliente, Mi proyecto → «Pedir un cambio» → «Enviar petición» → aviso de enviada y el equipo la ve (control: no se tocó).
- Mundo 4 — como cliente, Pagos y Resumen muestran sus datos de siempre (control).
- Mundo 5 — los demás roles no cambian: el menú es el mismo que antes (admin, vendedor, dev, marketing, diseñadora, finanzas, socio).
- Mundo 6 (fallo conocido, no medible por el agente) — un cliente con deal viejo a medias (`sent_to_client` o `client_revised`) ya no puede aceptarlo ni revisarlo. No se contó cuántos hay en la base real.

### Resultado del check en Render · 2026-11-21 (agente, solo sesión admin, `index-ARSvNQey.js`)
- C1a 1, 2, 3, 5, 7: OK. C1a-6: OK editar/borrar en página 2.
- C1b 1, 2, 3, 5, 6: OK. C1b-4: OK (solo había tareas del admin).
- C2-2 como admin: OK. Clientes falló al principio (migración `20240155` sin aplicar), ya aplicada y carga.
- C3-2 como admin: `/proposals` vuelve al inicio.
- Observado, sin decisión: tras guardar o tomar un lead la app salta a la pestaña donde queda el lead; Notificaciones salió una vez en inglés.
- Datos «PRUEBA-» (27 leads, 44 tareas) creados y borrados; Pool 0, Míos 3.
