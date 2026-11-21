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

### C3 — Alertas diarias · commit `c18d5a8` · 2026-11-21 · migración `20240156` aplicada
Alcance: solo sesión admin (la única disponible al agente). La corrida se fuerza con `POST /api/admin/alerts/run` desde la página, usando la sesión abierta (nunca imprimir el token). Ojo: la corrida forzada manda notificaciones y correos reales a las personas del equipo que tengan alertas (aceptado por Samuel: base de pruebas, sin datos reales).
Residuo conocido: hay leads, tareas y deals viejos que ya generan alertas; el conteo exacto no se conoce de antemano.
- Mundo 1 — crear una tarea «PRUEBA-vencida» con fecha pasada asignada al admin; forzar la corrida → la respuesta trae `notifications` ≥ 1 y `emails` ≥ 1 (el admin tiene correo) y en la campana aparece «Resumen diario del CRM: N alertas». Samuel confirma después en su bandeja que llegó UN correo con ese pendiente → (fallo) `error` que menciona la migración, `emails: 0` con `errors` de Resend, o ninguna notificación.
- Mundo 2 — forzar la corrida otra vez, el mismo día → `notifications: 0` y `emails: 0`; la campana no sube → (fallo) notificación o correo duplicado.
- Mundo 3 — un vendedor no recibe alertas de leads de otro → NO MEDIBLE por el agente (sin sesión de vendedor); cubierto por prueba automática. Samuel lo mira desde una cuenta de vendedor.
- Mundo 4 — Ajustes → Notificaciones: aparece «Correo diario del CRM»; apagarlo, recargar → sigue apagado; volver a encenderlo y dejarlo encendido. El efecto «al día siguiente solo notificación» no es medible hoy → (fallo) no aparece, o se enciende solo al recargar.
- Mundo 5 — el admin recibe el resumen del equipo: el «N alertas» de la notificación incluye la tarea de prueba y las alertas de otras personas del equipo (si las hay) → (fallo) N = 0 teniendo la tarea vencida.
- Limpieza: borrar la tarea «PRUEBA-vencida».

### C4 — Historial de cambios · commit `c18d5a8` · 2026-11-21 · migración `20240157` aplicada
Alcance: sesión admin. Residuo: los renglones del historial no se pueden borrar; los que creen estos mundos se quedan para siempre (aceptado, es base de pruebas).
- Mundo 1 — crear el lead «PRUEBA-reasignar» (tomarlo como admin), reasignarlo con motivo «PRUEBA motivo» a otra persona del equipo que pueda recibir (vendedor o admin distinto) → en el «Historial» de ese lead sale «<admin> lo pasó de <admin> a <otra persona>» con «Motivo: PRUEBA motivo» → (fallo) historial vacío, sin motivo, o error al reasignar.
- Mundo 2 — crear el deal «PRUEBA-deal» (desde un lead de prueba «Interesado»), ponerle mensualidad 500, guardar; luego cambiarla a 700 y guardar → en el Historial del deal salen la mensualidad $500 → $700 (y el monto si se cambió) y las etapas juntas, lo más nuevo arriba → (fallo) solo etapas, o sin valor anterior. Si no se puede crear un deal de prueba sin tocar datos reales, queda «no ejecutado».
- Mundo 3 — un vendedor ve el historial de su lead y no el de otro → NO MEDIBLE por el agente (sin sesión de vendedor); cubierto por la prueba contra Postgres real. Samuel lo mira desde una cuenta de vendedor.
- Mundo 4 — en la página «Historial» del menú (admin) no hay botones de editar ni borrar; filtrar por persona y por fecha cambia la lista. Con la sesión abierta, intentar desde la consola leer la tabla `crm_audit_log` directo y borrar con un id que no existe (`00000000-0000-0000-0000-000000000000`) → ambas son rechazadas por permisos; nada se borra → (fallo) la lectura directa devuelve filas, o el borrado no da error de permisos. Si no se puede hacer sin imprimir el token, «no ejecutado».
- Mundo 5 — control: Resumen, Leads, Deals y Ajustes cargan como antes; el menú del admin tiene «Historial» → (fallo) pantalla en blanco o un rol ve de más.
- Limpieza: borrar lead y deal «PRUEBA-» (su historial permanece).

### Resultado del check en Render · 2026-11-21 (agente + Samuel, `index-JDdjbYDL.js`, commit `c18d5a8`)
- C3-1: OK. Corrida forzada por Samuel desde la consola (el agente no pudo: sin tarea vencida y la consola con token está bloqueada): `alerts 7, notifications 5, emails 3, errors []`. Llegó UN correo a Samuel. Mundo mal escrito: Pendientes no deja poner fecha pasada; se midió con las alertas ya existentes.
- C3-2: OK. Segunda corrida el mismo día: `notifications 0, emails 0`.
- C3-3: no medido (sin sesión de vendedor). C3-5: correo de resumen del admin llegó; la campana no se confirmó.
- C3-4: OK (agente): el interruptor aparece, apagado sobrevive a recargar. «Al día siguiente solo notificación» no medido.
- C4-1: OK. Reasignar con motivo queda con quién, de quién a quién y motivo. C4-2: OK, mensualidad — → $500 → $700 con las etapas; el monto no se probó. C4-5: OK.
- C4-3: no medido (sin vendedor). C4-4: OK en pantalla (sin editar ni borrar, filtros); la lectura/borrado directo desde consola quedó bloqueada y no se midió (cubierto por PGlite).
- Observado, sin decisión: tras reasignar, la tarjeta muestra el dueño viejo hasta recargar; «Notificaciones en la Aplicación» se vio apagado y luego encendido al recargar.
- Datos tocados: lead y deal «PRUEBA-reasignar» (borrados); 3 renglones del historial quedan para siempre; Josep recibió el lead de prueba y su aviso.

### C6 — Chat de grupos: anteriores, búsqueda, archivos y menciones · 2026-11-21 · commit `3fa869d` (migración `20240158`)
Residuo conocido: el grupo General tiene pocos mensajes (menos de 200). Solo hay sesión admin. Dato de prueba permitido (Samuel, 2026-11-21): mensajes que empiecen con «PRUEBA-C6» en el grupo General y UNA imagen pequeña; el agente puede borrar con «Eliminar» solo esos mensajes. El archivo subido se queda en el almacén (residuo). NO mandar menciones a personas reales.
- Mundo 1 — abrir Grupos → General → el chat carga, NO hay botón «Ver anteriores» (menos de 200), hay lupa (Buscar) y clip (Adjuntar) → (fallo) botón «Ver anteriores» sin 200 mensajes, o faltan la lupa o el clip.
- Mundo 2 — enviar «PRUEBA-C6 texto» → aparece al instante, sin duplicarse → (fallo) duplicado, o error.
- Mundo 3 — lupa → buscar «PRUEBA-C6» → sale el mensaje; tocarlo lo resalta y lo deja a la vista; con una sola letra el botón Buscar está apagado → (fallo) no encuentra, no salta, o deja buscar 1 letra.
- Mundo 4 — clip → imagen PNG pequeña → aparece su nombre sobre el cuadro de texto; con el cuadro vacío «Enviar» está encendido; enviar → mensaje con miniatura; tocar la miniatura abre la imagen → (fallo) «Solo imágenes, PDF o texto…» (almacén/migración sin aplicar), miniatura rota, o Enviar apagado.
- Mundo 5 — clip → un archivo .zip → aviso «Solo imágenes, PDF o texto de hasta 10 MB.» y no se manda nada → (fallo) se manda, o se queda cargando.
- Mundo 6 — escribir «@» en el cuadro → la lista trae a los demás miembros y NO a la persona que escribe; NO enviar; borrar el texto → (fallo) se ofrece a uno mismo, o la lista sale vacía con miembros en el grupo.
- Mundo 7 — pedir `/api/file/group-chat-files/<ruta de la imagen>` SIN token → «Enlace no válido» (400); con un token inventado de 30 letras → 404; no pegar el token real en el reporte → (fallo) devuelve la imagen.
- Mundo 8 — «Eliminar» el mensaje con imagen y los de texto de prueba → quedan como «Mensaje eliminado» y la miniatura desaparece → (fallo) la miniatura sigue visible.
Para el check grande (no medibles solo con admin): C6-1 grupo con más de 200 mensajes llega al primero · C6-2 palabra de hace un mes · C6-3 alguien fuera del grupo no abre el enlace · C6-4 la mención llega como notificación a otra cuenta y abre el mensaje.

### CN4 — Carpetas, «Qué me toca» y Reglas de Wyrd · 2026-11-21 · commit `3fa869d` (migración `20240159`)
Residuo conocido: Reglas de Wyrd vacías a propósito (el contenido viene con los tutoriales). Solo hay sesión admin.
- Mundo 1 — el menú del admin trae «Carpetas» y «Reglas de Wyrd»; abrir Carpetas → vista «Por desarrollador» con una carpeta por persona; cada proyecto con Mes N, último aviso (o «Sin avisos todavía»), pedidos abiertos, cobros pendientes y créditos; lo que tiene pendientes primero; los proyectos sin persona en «Sin desarrollador» al final → (fallo) «No se pudieron cargar las carpetas» (migración sin aplicar) o pantalla en blanco.
- Mundo 2 — Carpetas → «Por vendedor» → agrupa por vendedor; sin vendedor va al final → (fallo) igual que la vista anterior o vacío.
- Mundo 3 — Reglas de Wyrd como admin → aviso «El admin aún no escribió las reglas.» y un cuadro para escribir; «Guardar» apagado mientras no cambie nada → (fallo) «No se pudieron cargar las reglas».
- Mundo 4 — escribir «PRUEBA-CN4» → Guardar → aviso de guardado; recargar → el texto sigue; borrarlo → Guardar → vuelve el aviso de vacío (dejar las Reglas VACÍAS al terminar) → (fallo) error al guardar, o el texto no sobrevive a la recarga.
- Mundo 5 (control) — abrir `/my-projects` como admin → NO aparece «Qué me toca» (es solo para el rol desarrollador) → (fallo) aparece el bloque.
Para el check grande: CN4-2 un desarrollador ve «Qué me toca» solo con lo suyo · CN4-3 un vendedor no puede abrir Carpetas ni escribiendo la ruta · CN4-4 que el desarrollador vea el texto de las Reglas.

### Resultado del check en Render de C6 y CN4 · 2026-11-21 (agente, solo sesión admin, `index-BqbgW4th.js`, anterior `index-ARSvNQey.js`)
- CN4 1-5: OK (Carpetas por desarrollador y por vendedor, Reglas vacías, guardar y recargar, sin «Qué me toca» para el admin). Reglas quedaron VACÍAS.
- C6 1, 2, 5, 8: OK. C6-3: OK, resalte visual sin confirmar (lo mira Samuel).
- C6-4 y C6-7 DIFIEREN: la imagen sube y se manda, pero la miniatura sale rota; `/api/file/group-chat-files/...` responde 401 `Unauthorized` (sin token y con token inventado). Causa en el código (sin tocar): `app.use("/api/", requireAuth)` (server.js:703) va ANTES de `app.get('/api/file/...')` (server.js:5197) y exige cabecera Bearer; un `<img>` o una pestaña nueva no la mandan. Es así desde el primer commit del proxy (`0e828a0`, 2026-11-05), así que probablemente afecta también a comprobantes, transcripts, archivos del cliente e imágenes de contenido (sin medir). Las pruebas no lo vieron: prueban el proxy solo, sin `requireAuth` delante.
- C6-6 OK (confirmado por Samuel): hay 2 cuentas llamadas «Samuel Estrada»; la lista de `@` mostró 4 de los 5 miembros porque la propia queda fuera.
- Residuo: 2 mensajes «Mensaje eliminado» en General; imagen PNG de 16 px sigue en el almacén `group-chat-files`.
- Repetición tras el arreglo `6c102a1` (agente, 2026-11-21, mismo bundle `index-BqbgW4th.js`; el cambio es de servidor): C6-4 OK (miniatura 16×16 se ve, al tocarla abre la imagen) y C6-7 OK (sin token 400 «Enlace no válido», token inventado 404, token real 200 `image/png`). Residuo: General con 3 «Mensaje eliminado»; 2 PNG de 16 px en `group-chat-files`.

### SW — «Ver como»: entrar a cuentas de prueba reales (puerta TEMPORAL) · 2026-11-21 · sin migración
Estado previo: puerta apagada en Render. Samuel la enciende: `node scripts/createTestAccounts.mjs <correo-base>` en el Shell de Render (crea `+prueba-vendedor`, `+prueba-dev`, `+prueba-cliente`), luego en Render `IMPERSONATION_ENABLED=1` y `IMPERSONATION_EMAILS=<la línea que imprime el script>`. Residuo conocido: las cuentas de equipo entran solas al grupo General (aparecen en Miembros y en la lista de `@`).
- Mundo 1 — como admin, junto al nombre (menú lateral) hay «Ver como» con «Yo (admin)», «PRUEBA vendedor · vendedor», «PRUEBA dev · dev», «PRUEBA cliente · cliente» → (fallo) no aparece, o aparece con la puerta apagada.
- Mundo 2 — elegir «PRUEBA vendedor» → recarga, franja roja «Estás dentro de la cuenta de prueba …» con «Volver a Admin», menú de vendedor; escribir `/folders` lo manda al inicio → (fallo) sigue con menú de admin o abre Carpetas.
- Mundo 3 — «PRUEBA dev» → `/my-projects` muestra «Qué me toca» solo con lo suyo; `/folders` bloqueado → (fallo) ve proyectos ajenos.
- Mundo 4 — «Volver a Admin» → de nuevo admin con su menú y sin franja → (fallo) se queda en la cuenta de prueba, o pide entrar otra vez.
- Mundo 5 — dentro de la cuenta de prueba NO hay selector «Ver como»; pedir otra entrada a mano devuelve 403 → (fallo) hay selector o entra.
- Mundo 6 — `/audit` (admin) muestra «entró como la cuenta de prueba …» por cada entrada → (fallo) sin renglón.
- Mundo 7 — con las variables borradas el selector desaparece y `/api/impersonate/options` da 404 → (fallo) sigue apareciendo.
Con las cuentas de prueba se podrán medir los mundos pendientes del check grande: CN4-2 (dev), CN4-3 (vendedor no abre Carpetas), CN4-4 (dev ve las Reglas), C6-3 (alguien fuera del grupo no abre el enlace), C6-4 (la mención llega a otra cuenta).

### Resultado del check de SW en Render · 2026-11-21 (agente, `index-DUfYT9MG.js`; 1.ª pasada con `IMPERSONATION_EMAILS=1` mal puesto = lista vacía, no medible; 2.ª pasada con los correos correctos)
- SW 1-6: OK. Selector con «Yo (admin)» + 3 cuentas PRUEBA; vendedor ve su menú (sin Carpetas, Reglas, Créditos, Equipo, Roles) y `/folders` lo manda al inicio; dev ve «Qué me toca» («Estás al día.», no está en ningún proyecto) y `/folders` lo manda al inicio; «Volver a Admin» restaura sin pedir login (2 veces); dentro de la cuenta de prueba no hay selector y el POST a `/api/impersonate` da 403; `/audit` tiene un renglón por entrada.
- Residuo: la primera entrada a vendedor y a dev pide el cuestionario «Bienvenido a Nebu» (bloquea); el agente lo contestó con datos de prueba (nombre «PRUEBA …», edad 30). SW-7 (cerrar la puerta) sin correr.
- Aparte: en `/audit` hay un renglón «entró como … (cliente)» de las 9:36 p.m. que el agente no hizo; lo más probable es una prueba de Samuel antes del check. El «Motivo: PRUEBA motivo» que se ve junto a él probablemente es de un renglón viejo de C4 (reasignación), porque este código escribe `reason` vacío.
- Cubre ya del check grande: CN4-3 (un vendedor no abre Carpetas) y parte de CN4-2 (el dev ve «Qué me toca» sin proyectos ajenos). Siguen: CN4-2 con un proyecto real del dev, CN4-4, C6-3 y C6-4.

### Segunda pasada con cuentas de prueba («Ver como») · 2026-11-21 · C6-3, C6-4 y CN4-4
Estado: puerta abierta; cuentas PRUEBA vendedor, dev y cliente. Las de equipo están en General; el cliente NO. Dato de prueba permitido: mensajes «PRUEBA-C6» en General y UNA imagen PNG pequeña (se borran con «Eliminar» al final, el archivo queda en el almacén); texto «PRUEBA-CN4» en Reglas de Wyrd (se deja VACÍO al terminar). Menciones SOLO a «PRUEBA dev» (nunca a personas reales). NO se crea ningún grupo ni cliente nuevo (avisaría al equipo real).
- Mundo P1 (C6-4) — como admin, en General escribir «PRUEBA-C6 hola @» y elegir «PRUEBA dev» de la lista, enviar; entrar «Ver como» PRUEBA dev → Notificaciones tiene «Te mencionaron en General»; al tocarla abre Grupos en General con ese mensaje a la vista → (fallo) no hay notificación, o abre el grupo sin llevar al mensaje.
- Mundo P2 (C6-3) — con la imagen que el admin subió a General: como PRUEBA dev (miembro) pedir a Supabase el enlace firmado del archivo con su propia sesión (POST /storage/v1/object/sign/group-chat-files/<ruta>) → responde 200; como PRUEBA cliente (NO miembro) la misma petición → NO da enlace (4xx); solo reportar códigos, nunca tokens ni la URL firmada → (fallo) el cliente obtiene enlace.
- Mundo P3 (CN4-4) — admin escribe «PRUEBA-CN4» en /rules y guarda; como PRUEBA dev /rules muestra ese texto sin cuadro de edición ni «Guardar» → (fallo) el dev no lo ve, o puede editarlo.
- Mundo P4 (control) — como PRUEBA vendedor, /rules lo manda al inicio → (fallo) abre las Reglas.
- Al final: Reglas VACÍAS, navegador de vuelta como admin, mensajes de prueba eliminados.
Queda fuera (pide crear un proyecto de prueba que avisa al equipo real): CN4-2 con un proyecto real del dev.
- Resultado (agente, 2026-11-21, `index-DUfYT9MG.js`, con las cuentas PRUEBA): P1 OK (la mención llega como notificación a PRUEBA dev y al tocarla abre General con ESE mensaje resaltado) · P2 OK (miembro: 200; cliente no miembro: 400 «Object not found», sin enlace; control admin 200) · P3 OK (el dev ve «PRUEBA-CN4» sin cuadro ni Guardar) · P4 OK (vendedor en `/rules` va al inicio). Reglas VACÍAS al final. Residuo: 2 «Mensaje eliminado» más en General, 1 PNG de 16 px más en `group-chat-files`, 1 notificación de mención (leída) en la cuenta PRUEBA dev.
- Con esto quedan CHECADOS C6-3 y C6-4, CN4-3 y CN4-4. Pendiente: CN4-2 con un proyecto real del dev (pide un proyecto de prueba que avisa al equipo real) y C6-1/C6-2 con un grupo de más de 200 mensajes / mensaje de hace un mes.

### Tercera pasada: CN4-2 con proyecto real, C6-1 (+200 mensajes) y C6-2 (mensaje de hace un mes) · 2026-11-21
Autorizado por Samuel («mide todos los mundos que quedan»), sabiendo que: se crea UN cliente/proyecto de prueba «PRUEBA-CN4 Cliente» con Alta rápida (avisa «Proyecto ganado» a los admins y finanzas reales; queda como residuo, no hay botón de borrar) y se agrega a «PRUEBA dev» al grupo. Sin correo ni teléfono reales, sin cobros, sin Stripe: si el alta pide dinero/correo real, STOP.
Preparación (admin): (1) Alta rápida de «PRUEBA-CN4 Cliente»; (2) en su grupo, «Agregar persona» → «PRUEBA dev»; (3) insertar por la API de la página (con la sesión de admin) 331 mensajes de usuario en ESE grupo en UNA sola petición: «PRUEBA-ANTIGUO» con fecha de hace 45 días y «PRUEBA-001»…«PRUEBA-330» con fechas de hace 30 días más i minutos. TODAS con fecha anterior a la creación del grupo → no cuentan como no leídos para nadie del equipo real.
- Mundo Q1 (CN4-2) — como PRUEBA dev, /my-projects: «Qué me toca» NO dice «Estás al día» y nombra el proyecto de prueba con piezas del plan pendientes; la lista solo trae ese proyecto (no los reales) → (fallo) ve proyectos ajenos o «Estás al día».
- Mundo Q2 (C6-1) — como admin, abrir ese grupo: carga 200 mensajes (los más recientes, termina en «PRUEBA-330»), aparece «Ver anteriores»; cada clic suma 50 sin saltar la posición de lectura (el mensaje que estaba arriba sigue en su sitio); se repite hasta que el botón desaparece y arriba está «PRUEBA-ANTIGUO» → (fallo) el botón no sale, se pierde la posición, quedan mensajes sin cargar o el botón no desaparece.
- Mundo Q3 (C6-2) — recargar el grupo, lupa → «PRUEBA-ANTIGUO» → sale 1 resultado; tocarlo lo muestra resaltado aunque no estuviera cargado → (fallo) no lo encuentra o no salta.
- Resultado de la tercera pasada (agente, 2026-11-21, `index-DUfYT9MG.js`): Q2 (C6-1) OK: 200 iniciales, 3 clics (+50, +50, +32), el mensaje de arriba se queda en la misma posición (y=284 px antes y después), el botón desaparece y arriba queda PRUEBA-ANTIGUO. Q3 (C6-2) OK: la búsqueda encuentra el mensaje de hace 45 días y salta a él aunque no estuviera cargado (resalte de la burbuja sin confirmar a ojo; lo mira Samuel). Q1 (CN4-2): MITAD OK. El dev solo ve el proyecto de prueba, ningún proyecto real (aislamiento OK). «Qué me toca» dice «Estás al día»: es CORRECTO por diseño, el mundo estaba mal escrito. Causa: la migración 20240155 deja las piezas del plan APAGADAS en un proyecto sin propuesta (Alta rápida), el proyecto nació hoy (no cuenta como sin aviso) y no hay pedidos de cambio. Lo positivo de «Qué me toca» con datos reales queda sin medir en vivo (lo cubren las pruebas de PGlite y de pantalla); medirlo exigiría un deal con propuesta o un cliente real con pedido de cambio.
- Residuo de esta pasada: cliente/deal/grupo «PRUEBA-CN4 Cliente» ($0, «Sin panel»; Jp Rocha y otro admin son miembros; PRUEBA dev agregado); 331 mensajes PRUEBA con fecha antigua; aviso «Proyecto ganado» a admins y finanzas reales (no verificado); no hay botón para borrarlos.
