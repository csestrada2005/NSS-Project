# QUEUE.md — Cola de Wyrd Forge

Lo que falta por hacer, en palabras simples. Claude la lee al empezar cada sesión y la actualiza al cerrar.
Regla: las sesiones existen para ACHICAR esta cola. Un hallazgo nuevo va en una sección que ya exista.

- Versión corta (rehecha 2026-10-19). El historial completo con la evidencia de cada bloque está en git:
  `git show bce1b10:QUEUE.md` (hasta 2026-10-19) y `git show c1c83b3:QUEUE.md` (hasta 2026-10-08).
- Último estado: `main` en Render (2026-10-21, ver `git log`; antes `bce1b10`). Revisar con `git log` antes de confiar en un hash.
- Herramientas del agente: CodeGraph (`.codegraph/`, local), MCP de Caveman, plugin Ponytail (mapa apagado,
  `PONYTAIL_MAP=0`); `scripts/setup-agent-tools.sh` los reinstala.
- Gasto de uso (2026-10-19): una sesión por bloque (`/clear` al cerrar); consolas filtradas o guardadas como archivo, no
  pegadas completas; hook `codegraph prompt-hook` quitado (metía ~16 KB por mensaje).
- Para checar: Ctrl+F5 y confirmar que el `index-*.js` de la consola es nuevo (si no, el mundo es "no medible").

---

## CRM NEBU (arrancó 2026-11-01, reconstruir sobre lo existente; Wyrd y CRM separados)
- **Bloque 1 Cimientos: HECHO EN CÓDIGO, CHECADO por Samuel 5-nov.** Samuel debe aplicar `supabase/migrations/20240115000000_crm_roles_and_lockdown.sql` (DB principal) ANTES del check. Roles nuevos (marketing, disenadora, finanzas, socio), sin autoasignar `cliente`, cliente sólo lee deals/pagos, pagos del vendedor sólo los suyos. Correo `@nebustudio.com` para roles de equipo; invitación de cliente `POST /api/admin/clients/invite` (admin; Render: `CRM_RESEND_API_KEY`, opcional `CRM_MAIL_FROM`).
- Mundos: M1 aprobar vendedor @nebustudio · M2 Gmail no puede pedir ni se aprueba · M3 invitar cliente → ve sólo su proyecto · M4 sin rol no ve «Cliente» · M5 vendedor sin /metrics ni /ai-studio · F1 consola no cambia rol · F2 cliente A no ve B · F3 aprobar 2 veces = 409 · F4 tus 3 cuentas entran igual.
- **Check bloque 1 (2026-11-01):** M1, M2, M5 ✓. M4 = misma pantalla que M2. F1 y F3 sin medir en vivo (cubiertos por pruebas automáticas). M3/F2 esperan el botón de invitar.
- **Bloque 1b (2026-11-01, CHECADO por Samuel 5-nov):** marco común Login/rol/pendiente con scroll (antes se cortaba logo y botón); rol: sólo dev, vendedor, marketing, diseñadora, finanzas (`admin` y `socio` sólo a mano en la DB; servidor no los aprueba), sin correo Nebu sólo mensaje; español por defecto en todo el CRM (`LanguageContext`; pantallas con texto fijo en inglés siguen así: contactos, proyectos, pagos, notificaciones); búho solo = `NEBU_LOADER_FULL` (A, 45vmin, tope 380px), también en Wyrd (`StudioLayout`). No medido en celular.
- Pendiente: botón de invitar en la UI (hoy sólo el endpoint), `nebustudio.com` verificado en Resend (sin comprobar), `projects`/`contacts` siguen abiertos a todo el equipo (bloques 2-3), contraseña del cliente invitado = «olvidé mi contraseña».
- **Bloque 1d (2026-11-02, tema claro/oscuro CRM+Wyrd, `d05c19a`): HECHO, check de Samuel OK salvo 3 arreglos ya subidos.**
- **Bloque 2a (2026-11-02, ESPERA que Samuel aplique `supabase/migrations/20240116000000_crm_core.sql` en la DB principal):** leads dentro de `contacts` (Pool + `claim_lead`/`release_lead`), grupos/mensajes, tareas, encuesta del perfil; sin pantallas aún. 18 pruebas en Postgres real (`server/pgCrmCore.test.js`). Borra TODAS las políticas viejas de `contacts` (no se pudieron leer); `dev` sigue leyendo todos los contactos (revisar en 2b). 2b = pantallas de leads.
- **Bloque 2b-1 Leads (2026-11-02, CHECADO por Samuel 5-nov; migración 2a ya aplicada por Samuel):** pantalla `/leads` (Pool, mis leads, agregar) para vendedor y admin; marketing sólo agrega; dev y cliente no entran. B: el vendedor ya no tiene «Contactos» (la ruta sigue para admin/dev). Falta: columna con el NOMBRE del dueño para el admin (necesita endpoint de servidor, va en 2c). Mundos M1–M6, F1. 2b-2 = deal completo, 2b-3 = dashboard del vendedor.
- **Bloque 2b-2 Deal completo (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240117000000_crm_deals.sql`):** `/deals` nuevo (Propuesta → Negociación → Ganado/Perdido, precio, mensualidad, deadline, historial por trigger); «Crear deal» desde un lead Interesado; etapas viejas pasan a Propuesta; admin ve todos los deals. Lo viejo (enviar al cliente, colaboradores) vive en `/deals/legacy`. Mundos: lead Interesado muestra el botón; deal hereda nombre/descripción; v2 no ve el deal de v1; admin ve todos; cambio de etapa queda en historial; el anticipo de Stripe marca Ganado sin romperse. 2b-3 = dashboard del vendedor.
- **Bloque 2b-3 Dashboard del vendedor (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240118000000_crm_targets.sql`):** `SellerDashboard` para el vendedor (el dev conserva `DevDashboard`); meta en `revenue_targets` fijada por el admin (hoy por SQL, pantalla en 2c). Regla de pago del vendedor anotada en `CRM.md` (10% de la mensualidad por mes, mín. 3 meses). Mundos: sin datos = ceros sin error; con meta la barra avanza; deadline mañana y lead Nuevo de hace 5 días salen en «Para hoy»; v2 no ve lo de v1; admin sigue con su dashboard. SIGUIENTE: 2c (admin: pendientes/tareas, reasignar, meta, carpetas por dev/vendedor, nombre del dueño de cada lead).
- **Bloque 2c-1 Equipo y Roles (2026-11-02, CHECADO por Samuel 5-nov; sin migración nueva, usa la 20240118):** `/team` (equipo, números, meta del mes) y `/roles` (otorgar rol incl. admin/socio) sólo para admin; endpoints `GET /api/admin/team` y `POST /api/admin/users/:id/role`. Mundos: vendedor/dev/cliente no entran a /team ni /roles; admin fija meta y el vendedor la ve; otorgar rol avisa a la persona; no se cambia el propio rol; correo no Nebu no recibe rol; admin pide confirmación roja. Orden acordado: 2c-1 → 2c-3 (pendientes/tareas, todos los roles) → 2c-2 (reasignar leads/deals con nombre del dueño).
- **Bloque 2c-3 Pendientes (2026-11-02, CHECADO por Samuel 5-nov; sin migración, usa la 20240116):** `/tasks` para todo el equipo (no cliente): anotar las propias, marcar pendiente/en curso/hecha, borrar las que uno se anotó; admin ve «Todos» y asigna a cualquiera. Mundos: vendedor no ve «Todos» ni puede asignar; marketing recibe la tarea del admin; la tarea del admin no se puede borrar por el asignado; una tarea vencida sale roja y en «Para hoy». SIGUIENTE: 2c-2 (reasignar leads/deals + nombre del dueño).
- **Bloque 2c-2 Reasignar (2026-11-02, CHECADO por Samuel 5-nov; sin migración):** el admin ve el dueño de cada lead (Pool y «Todos los leads») y el vendedor de cada deal; `POST /api/admin/reassign` pasa un lead/deal a otro vendedor o admin y avisa a los dos. Mundos: el vendedor anterior deja de ver el lead/deal; el nuevo lo ve y recibe notificación; asignar a marketing se rechaza; mismo dueño = 409; un lead del Pool asignado sale del Pool. **CIERRA EL BLOQUE 2 (a, b-1/2/3, c-1/2/3).** Falta para el check final aplicar 20240116, 20240117 y 20240118. SIGUIENTE (propuesta): bloque 3 = grupos y chat.
- **Bloque 3 Grupos y chat (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240119000000_crm_groups.sql`):** `/groups` con chat en tiempo real (texto y enlaces; archivos con el panel del cliente). Un deal que pasa a Ganado (a mano o por el pago del anticipo) crea su grupo con vendedor + admins + finanzas, mensaje del sistema y aviso; el admin agrega al dev (se le avisa); grupo «General» con todo el equipo (quien recibe rol de equipo entra solo); no leídos en el menú; los avisos abren el chat. Los deals ya ganados NO tienen grupo. La migración agrega `crm_group_messages` a la publicación de Realtime. Mundos: grupo al ganar un deal; v2 no lo ve; finanzas sí; el admin agrega al dev; mensaje en tiempo real en otra cuenta; no duplicar al reabrir; no leídos suben y bajan; nadie escribe como «sistema».
- **Pendientes menores (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240120000000_crm_minor.sql`):** botón «Invitar cliente» en `/team`; «Quitar acceso» en `/roles` (`POST /api/admin/users/:id/revoke`); etiqueta «Pronto» en Métricas y AI Studio; aviso al recibir una tarea de otra persona (abre `/tasks`); quien se queda sin rol o pasa a cliente sale de «General». Mundos: invitar sin proyectos libres avisa; quitar acceso deja la pantalla de pendiente; no a uno mismo; tarea del admin notifica; marketing→cliente sale de General. Pendiente de Samuel: `CRM_RESEND_API_KEY` en Render y verificar `nebustudio.com` en Resend. SIGUIENTE: bloque 4 (encuesta, personalidad, emparejamiento).
- **Bloque 4 Encuesta y emparejamiento (2026-11-02, CHECADO por Samuel 5-nov; SIN migración):** pantalla de bienvenida obligatoria (nombre, edad; vendedor y dev además 8 preguntas) que bloquea el CRM hasta completarse (`SurveyGate`; fail-open si la base falla); en `/team` el admin ve edad y los 4 ejes de cada persona; en el grupo de un deal ganado SIN dev el admin ve «Desarrollador sugerido» (parecido, máx. 3 proyectos, confirma con un clic). Decididos por Samuel: A obligatoria, sin CV, parecidos, el admin confirma. Mundos: usuario nuevo ve la encuesta antes que el CRM; completa y no se la vuelven a pedir; marketing sin cuestionario; v1 no ve el perfil de v2; dev con 3 proyectos no se sugiere; sin dev con cuestionario dice que elija a mano. OJO: los usuarios que YA existen (incl. Samuel) verán la encuesta en su siguiente entrada. SIGUIENTE: ver «Orden propuesto» de CRM.md (panel desarrolladores, cliente, cobro con Stripe).
- **Bloque 5 Panel de desarrolladores (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240121000000_crm_project_updates.sql`):** `/my-projects` (sólo dev): sus proyectos (grupos de proyecto), el vendedor de cada uno y updates que escribe el dev (se copian como aviso al grupo). Mundos: dev del grupo escribe y el vendedor lo ve; vendedor/dev ajeno no pueden escribir; dev ajeno no lee. Fuera: tutorial de devs (ver abajo), tareas por proyecto y acceso al hub (un deal no está ligado a un proyecto de Wyrd).
- **Bloque 6a Panel del cliente (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240122000000_crm_client_panel.sql`):** `/portal` (sólo cliente): avances (los updates del dev), versión publicada en iframe aislado donde puede navegar pero no editar, pedir cambios (avisa a admin/vendedor/dev) y archivos/enlaces (bucket privado `client-files`, 10 MB). En el studio: menú izquierdo > «Publicar para el cliente» (foto fija; la primera vez el dev elige el proyecto). El equipo ve cambios y archivos en `/my-projects`. Mundos: sin publicar -> «aún no hay versión»; dev sigue editando -> el cliente no ve cambios hasta republicar; otro cliente no ve nada; vendedor no publica. Pagos/Stripe (6b) quedan para el FINAL del CRM, por decisión de Samuel.
- **Bloque 7a Marketing + Diseñadora (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240123000000_crm_content.sql`):** `/content` «Contenido» (marketing, diseñadora y admin): carrusel, plan, idea y ya publicado (métricas en texto libre), con imágenes (bucket privado `content-files`) y enlaces. Marketing crea los 4 tipos; la diseñadora sólo «Idea»; cada quien borra lo suyo, el admin todo. Límite: no hay edición en la pantalla (la base sí la permite); se borra y se vuelve a crear. Mundos: diseñadora no crea plan/carrusel; vendedor/dev/finanzas/cliente no ven nada; imagen no permitida se rechaza.
- **Instrucciones por rol: QUITADAS (2026-11-02, decisión de Samuel):** se harán videos por rol; la migración 20240124 se borró sin aplicarse. Calificación: DESCARTADA. ORDEN ACORDADO: Finanzas (admin + finanzas) y DESPUÉS Créditos por proyecto con control real en Wyrd (cirugía propia; pestaña «Créditos» del admin; dev sin créditos en un proyecto no usa la IA ahí; botón «pedir más»).
- **Bloque 7c-F1 Finanzas, el dinero del mes (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240124000000_crm_finance.sql`):** `/finanzas` (admin + finanzas): costos fijos (se repiten hasta «terminarlos») y variables, cobrado del mes (pagos «pagado» de `/finance`), ganancia, últimos 6 meses, por cobrar, mensualidades vs costos fijos. TODO en pesos (supuesto: los pagos ya están en pesos). Campo «origen» listo para la tarjeta de la empresa. Mundos: fijo anotado en un mes cuenta en los siguientes hasta terminarlo; variable sólo su mes; pendiente no cuenta como ingreso; vendedor/dev/marketing/diseñadora/socio/cliente no ven nada. SIGUE F2: tipo de cambio, créditos de Forge por proyecto, gastos extra, ligar pago y proyecto de Wyrd, comisión 10% x 3 meses, aviso de gasto alto.
- **Bloque 7c-F2 Finanzas, rentabilidad por proyecto (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240125000000_crm_finance_projects.sql`):** pestaña «Proyectos» en `/finanzas`: por proyecto ganado, cobrado (pagos asignados), créditos de Forge en pesos (dólares x tipo de cambio; incluye uso del admin), gastos extra, comisión ESTIMADA (10% x mensualidad x 3), margen y aviso si los costos pasan el % de lo cobrado. El admin liga cada proyecto con su proyecto de Wyrd (también vale la liga de «Publicar para el cliente») y asigna los pagos sueltos. `payments` no se tocó. Mundos: proyecto sin liga a Wyrd = créditos 0; pago pendiente no cuenta; vendedor/dev/etc. no ven nada. SIGUE: Créditos por proyecto con control real en Wyrd (cirugía propia).
- **Créditos por proyecto (2026-11-02, ya en `main` y migraciones `20240126`/`20240127` aplicadas; el check se pasó al CHECK CONJUNTO FINAL con el flujo completo, decisión de Samuel; tocó `server.js`; si algo falla: `PROJECT_CREDITS_ENFORCE=off`; la tabla de transacciones NO tiene regla sobre `type`, así que `deduction` es válido; hoy sólo hay 92 filas `admin_usage`, nunca se ha cobrado una cartera):** un dev (rol `dev`, no admin ni cartera ilimitada) gasta sólo lo que el admin le otorgó para ESE proyecto (pestaña `/credits`, admin). Revisión previa y cobro leen `crm_project_credits`; sin saldo = 402 «pídeselos al admin»; la barra del chat muestra el saldo del proyecto + «Pedir más». Interruptor: `PROJECT_CREDITS_ENFORCE=off` en Render. Reglas en `server/projectCredits.js`. Límites: falla abierta si la base no contesta; el proyecto lo manda el navegador (el dev sólo puede gastar de su propia fila). `20240126` corrige que Finanzas F2 contaba `spend` y el cobro real es `deduction`.
- **Transcripts de videollamadas (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240128000000_crm_transcripts.sql`):** sección «Transcripts» en Grupos (botón en grupos de proyecto), Mis proyectos y panel del cliente. Texto pegado y/o archivo (PDF/TXT/MD/VTT, 10 MB, bucket privado `transcripts`) con título y fecha. Lo suben equipo y cliente; el cliente ve los suyos y los que el equipo marca «compartir»; edita/borra quien lo subió (admin todo). Aviso al grupo y a los miembros. La migración TAMBIÉN reemplaza las 2 reglas de storage de `client-files` (mismas condiciones, con CASE). Mundos: no compartido = el cliente no lo ve ni su archivo; otro cliente/dev ajeno nada; archivo no permitido se rechaza; si falla subir no queda registro huérfano.
- **Oficina virtual (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240129000000_crm_office.sql`):** `/office` «Oficina» (todo el equipo, no cliente): «Ahora» (quién está y en qué proyecto de Wyrd o sección del CRM) y «Horas» hoy/7/30 días (cada quien las suyas, el admin todas). `WorkPing` (en `App.tsx`) avisa «sigo aquí» cada minuto SÓLO con pestaña visible y movimiento en los últimos 5 min; no mide clientes ni sin rol; nunca guarda lo escrito. 90 días de sesiones y luego totales por día (la retención la corre el admin al abrir la Oficina). Límite: las horas son un mínimo (el primer minuto de cada sesión no cuenta); movimiento DENTRO del iframe del preview no cuenta (el tope de 5 min lo tolera). Mundos: sale de «Ahora» a los 3 min; pestaña oculta/quieta no suma; 2 pestañas no duplican; cliente invisible; horas ajenas sólo admin.
- **Agente analista (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240130000000_crm_analyst.sql`; tocó `server.js` con UN endpoint nuevo `POST /api/admin/analyst/run`):** `/analyst` «Analista», SÓLO admin (pantalla, endpoint con `requirePlatformAdmin` y tablas con RLS admin). Botón «Analizar ahora»: reglas fijas (`server/analyst.js`: pagos vencidos, margen/costos de proyectos, mes en pérdida, mensualidades vs fijos, leads/deals fríos, metas, peticiones de cambio sin respuesta, créditos, tareas vencidas, personas sin entrar, roles por aprobar) + lectura de `claude-sonnet-4-6` (solo números y títulos; sin chats, transcripts ni ids). Máx 5 corridas en 24 h; «Atendido» oculta hallazgos en los siguientes reportes. Nunca modifica datos. Si la IA falla el reporte sale igual con las reglas; con todo en orden no llama a la IA. Límites: el costo del Analista no se suma a Finanzas; sin corrida automática. Mundos: un rol que no es admin no ve la pantalla ni puede llamar al endpoint; sexta corrida = 429; pago vencido aparece en «Urgente».
- **Cobro con Stripe, modo PRUEBA primero (2026-11-02, CHECADO por Samuel 5-nov; aplicar `supabase/migrations/20240131000000_crm_charges.sql`; poner en Render `CRM_STRIPE_SECRET_KEY` y `CRM_STRIPE_WEBHOOK_SECRET`; verificar `APP_URL`; tocó `server.js`: webhook `POST /api/crm/stripe/webhook` registrado ANTES del parser JSON + `POST /api/crm/charges` + `POST /api/crm/charges/:paymentId/checkout`):** admin/finanzas crean cobros (mensualidad del mes o pago único) en Finanzas > Proyectos; el cliente ve «Pagar» en sus pagos (`/finance`), paga en pesos con Stripe Checkout, el webhook marca pagado, lo liga al proyecto y avisa. Opción B de Samuel (mes a mes, no suscripción). El Analista avisa si falta generar la mensualidad del mes. Llaves y webhook PROPIOS, separados de Wyrd. Idempotente (`crm_stripe_events`). Mundos: pago exitoso = pagado+ligado+avisos una vez; reintento no duplica; firma falsa 400; otro cliente 403; monto/moneda distintos no marcan pagado y avisan; sin llaves «no configurado»; la misma mensualidad dos veces = 409. HALLAZGO PENDIENTE DE DECISIÓN: el webhook VIEJO de Wyrd (`/api/credits/webhook`, compra de créditos y anticipo viejo en USD) está DESPUÉS de `app.use(express.json())`, así que recibe el cuerpo ya parseado y la firma de Stripe nunca se puede verificar (probado con experimento aislado); coincide con 0 filas de compra en `forge_credit_transactions`. NO se tocó.
- **Rediseño «papel y tinta» (2026-11-02, CHECADO por Samuel 5-nov; sin migración; SOLO estilos):** botones y recuadros de texto calcados del formulario de nebu-agentes-ai.com (`src/neoPaper.css`, cargado en `main.tsx` tras `index.css`), para CRM, Wyrd, sus ventanas y el chat. Claro = la landing. Oscuro = fondo negro, bordes/sombras rojos, TEXTO BLANCO, sombra del botón rojo en rojo oscuro (si no se funde). Las tarjetas siguen «sólo al pasar el mouse» (decisión previa de Samuel); no cambian menú, pestañas, íconos, casilleros ni tipografías. Búho de carga: tinta en claro / rojo en oscuro (`--nebu-owl`); búho 3D: igual en claro, armadura roja y acento blanco en oscuro (`owlTheme.ts`). Marcas `data-slot/data-variant` en Button e Input. Mundos: claro e igual a la landing; oscuro sin rojo sobre rojo ilegible; Wyrd (dashboard, studio, ventanas, chat) coherente; foco con teclado visible; sin barra horizontal en teléfono; «reducir movimiento» sin levantar botones. Límite: «Guardar» y «Borrar» son los dos rojos en oscuro (se distinguen por el texto). Pendiente opcional: tipografías iguales en oscuro (hoy Outfit/Inter).
- **Páginas de entrada «papel y tinta» (2026-11-02, CHECADO por Samuel 5-nov; sin migración; SOLO estilos):** login, selector de rol y aprobación pendiente (comparten `AuthFrame`) con el estilo de la landing: Archivo Black + Hind, etiqueta roja, botones con sombra dura, roles como las «chips» del formulario. Búho = `logo.png` teñido con máscara (negro en claro, ROJO en oscuro), 256 px en el login y 176 px en las otras. Antes eran siempre oscuras; ahora **claro por defecto** con interruptor arriba a la derecha (misma preferencia `nebu-theme` que el CRM y Wyrd). Se quitó el botón magnético del login (la landing no lo tiene). Textos intactos. Mundos: login claro/oscuro con búho negro/rojo; elegir un rol lo «hunde» y habilita Continuar; correo que no es @nebustudio.com no ve roles; la pantalla de carga del login usa el búho de línea con el color del tema; el interruptor recuerda la elección.
- **Rediseño del CRM, bloques 1-4 (2026-11-02, CHECADO por Samuel 5-nov; `CHECK_MANUAL.md` tiene la lista paso a paso; sin migración):** sin «View as» ni «Métricas»; Approvals = página `/approvals` (admin); «Forge» abre directo el constructor (sin Novy ni AI Studio; `/ai-studio` redirige); barra de arriba bilingüe («NEBU Analista»); cargas con 3 puntitos grandes (`PageLoading`); un solo rojo de marca; dropdowns con estilo (`ui/Select`, reemplaza los 25 `<select>`); tarjetas con borde y sombra siempre; ventanas con entrada animada (sin animación de salida); botones sueltos con estilo por forma; textos fijos en inglés → `tr(lang, …)`. **Bloque 5:** «Dashboard» pasa a «Resumen» (`pages/resumen`): una tarjeta por área con cifras y «Ver todo»; cada tarjeta carga sola y las visibles las marca el rol; el cliente conserva `ClientDashboard`; se borraron Admin/Dev/SellerDashboard.
- **Webhook viejo de Wyrd ELIMINADO (2026-11-02, pedido de Samuel):** `/api/credits/webhook` nunca verificó firma (iba tras `express.json()`). Siguen en `server.js` los creadores de pago de paquetes de créditos y del anticipo del 50% de un deal; sin webhook que los cierre no acreditan ni crean proyecto. Decidir después: apagarlos o rehacerlos sobre el webhook del CRM.
- **Bloque 6 — memoria de pantallas (2026-11-02):** `utils/dataCache.ts` (`useCachedState`, `peekCache`/`putCache`): cada pantalla del CRM guarda lo último que cargó y lo muestra al volver mientras pide lo nuevo; botón «Actualizar» en la barra de arriba (remonta la pantalla, sin recargar la página). Vive sólo en la pestaña y se borra al cambiar de persona/cerrar sesión. Sin cubrir: Ajustes, detalle de proyecto del cliente y paneles de detalle. `wyrdDialog.test` es intermitente (1 de 8, igual sin estos cambios).
- **Dominio de correo SIN exigir, TEMPORAL (2026-11-02, pedido de Samuel):** `ENFORCE_TEAM_DOMAIN = false` en `src/utils/roleAccess.js`; cualquier correo puede pedir rol (el admin sigue aprobando). **Volver a `true` antes de abrir el CRM a gente real.** Además: Roles → «Eliminar persona» (`DELETE /api/admin/users/:id`, `server/userDelete.js`): sólo si no es uno mismo/admin y no tiene proyectos de Wyrd ni historial en el CRM (si no, se le quita el acceso).
- **Tras el check (2026-11-02):** Aprobaciones se fusionó en Roles (solicitudes arriba, rol pedido ya puesto + Confirmar/Rechazar; `/approvals` redirige); sesión sin perfil reintenta y, si la cuenta ya no existe, cierra sesión (`AuthContext`); el perfil guardado en el navegador sólo vale para su dueño; la ventana lateral del deal se cierra al guardar; ventanas del CRM con el marco de las de Wyrd (`nebu-modal`, fondo difuminado). **Pendiente (decisión de Samuel):** devs crean proyectos de Wyrd sólo con un cliente ligado + quitar el build gratis.
- **«Crear en Forge», bloque 1 de 4 (2026-11-03, HECHO, CHECADO por Samuel 5-nov):** el proyecto nace de la tarjeta del cliente. Migración `20240132_crm_group_brief.sql` (APLICAR en la DB principal; sólo agrega una función, sin dinero en el brief) + tarjeta en «Mis proyectos» (Por iniciar / En Forge, brief, botón «Crear en Forge» que va a `/forge?crmGroup=<id>`) + Finanzas dice «Por iniciar». Pruebas: `pgCrmBrief.test.js` (Postgres real).
  **Bloque 2 (2026-11-03, HECHO):** `/forge?crmGroup=` abre «Nuevo proyecto» con la compañía y los archivos del cliente (o el proyecto si ya existe). Migración `20240133_crm_create_forge_project.sql` (APLICAR; crea el proyecto y la liga en un paso; ALREADY_LINKED si el grupo ya tenía).
  **Decisiones de Samuel (2026-11-03):** cuota automática de **15 USD** por proyecto (opción C, reemplaza A/B; sin datos aún, Finanzas se construye después); 1 dev + admin ilimitado; mensualidad = cuota única + «pedir más»; sin 2º dev; marketing/diseñadora/socio no crean proyectos; mensaje dev sin proyectos: «Aún no tienes proyectos. El admin te agrega cuando se gana un deal.»; antes del lanzamiento CRM y Wyrd se ponen en estado 0.
  **Bloque 3 (2026-11-03, HECHO; frase de Samuel recibida; APLICAR `20240134_crm_dev_no_loose_projects.sql`):** regla restrictiva nueva (la «owner» no se toca) que rechaza el INSERT suelto de un `dev`; `crm_create_forge_project` da 4500 unidades (15 USD) al dev; el dev ya no ve «Nuevo proyecto» ni «1 construcción gratis» y ve su mensaje. Quitar la regla: `drop policy "forge_projects: dev no inserta suelto" on forge_projects`.
  **Bloque 4 (2026-11-03, HECHO; APLICAR `20240135_crm_project_group.sql`):** «Publicar para el cliente» pregunta el grupo sólo si el proyecto es suelto (admin); los nacidos de «Crear en Forge» sólo confirman. Con esto el flujo de 4 bloques queda COMPLETO; falta el CHECADO por Samuel 5-nov (migraciones 32 a 35 aplicadas en este orden).
  **Pendiente menor:** un proyecto suelto del admin puede elegir en el selector un cliente que ya tiene otro proyecto (no se bloquea). Antes: bloque 4 («Publicar para el cliente» sin pregunta de grupo).
- **Pedidos de Samuel tras el check (2026-11-03, SIN diseñar, esperan su ok):** (1) Grupos: «Miembros» y el selector «elegir una persona» «vibran» con muchos miembros → botón «Miembros» y «Gente activa (n)». (2) «Pipeline» pasa a «Deals». (3) Pestaña NUEVA «Clientes»: invitar a un cliente y ligarlo a un deal/proyecto ya creado (hoy `InviteClient` en Equipo sólo liga a la tabla vieja `projects`: «No hay proyectos sin cliente»). (4) Flujo del deal: lead interesado → Deals; primero una página con transcript o notas → se arma la propuesta (nombre, precio con mensualidades ya contadas, deadline, alcance; referencia: PDF en «nebu-referencias») → se manda por correo (el del lead o a mano) → pasa solo a «Negociación» → vendedor marca «Ganado» → el admin crea el portal en «Clientes».
  **Decisiones (2026-11-03):** plan SIEMPRE «Plan NEBU» (manual en `Documents/nebu-referencias`: 5 componentes); precios editables; PDF con librería nueva y el diseño de la cotización Oribela (crema, negro/rojo, Gantt); correo con PDF por Resend del CRM; IA sin límite por vendedor; «Clientes» sólo admin, invita a un deal ganado; al «Ganado» el vendedor elige forma de pago. Orden: Clientes → Grupos → Deals (nombre) → Deals A/B/C. NUEVO: un solo panel «Plan del cliente» para web/sistema (Forge, automático), anuncios (outsource), mejoras (bolsa 8 h) y capacitación (1 sesión/mes); ver diseño en el chat. **CONTRADICCIÓN a resolver:** el manual dice $25,000+IVA/mes, sin descuentos; la cotización Oribela usa $45,500 lista / $37,000 promo y esquemas de pago.
  **Bloque «Clientes» (2026-11-03, HECHO, sin migración):** pestaña `/clients` sólo admin; invita a un deal GANADO (`/api/admin/clients/invite` acepta `dealId`, pone `deals.client_profile_id`); se quitó «Invitar cliente» de Equipo. **Siguen:** Grupos, «Pipeline»→«Deals», Deals A/B/C, panel «Plan del cliente» (el cliente sólo ve lo que se le vendió). Precio: valor inicial promo $25,000 / lista $30,000 + IVA, editables; formas de pago de promo SIEMPRE incluidas; cronograma de la cotización. Logo recibido en `public/` (nombre con acentos, sin commit aún: renombrar y reducir al usarlo).
  **Bloque Grupos (2026-11-03, HECHO, sin migración):** el «vibrar» era un CICLO INFINITO de peticiones (el chat se re-armaba en cada render: ~224 peticiones en 0.4 s en la prueba); arreglado con `onRead` estable. Encabezado «Gente activa N» (regla de la Oficina virtual) y botón «Miembros (n)» con la lista y «Agregar persona» dentro. Revisar si otro componente repite ese patrón (callback en línea dentro de las dependencias de un efecto).
  **Deals A (2026-11-03, HECHO; APLICAR `20240136_crm_proposals.sql`; necesita `CRM_RESEND_API_KEY`):** «Crear deal» abre la página `/deals/:id/proposal` (transcript, datos, precios promo $25,000 / lista $30,000 editables con tabla de 3 formas de pago, 5 piezas, textos); «Enviar» manda el correo (sin PDF), pasa solo a Negociación y llena alcance y deadline (envío + 3 meses); «Ganado» pide forma de pago y fija el valor, sin mensualidad (se renegocia a los 3 meses). El menú lateral del vendedor ya no edita precio; la edición manual quedó sólo para admin. Moneda MXN. **Siguen:** B (IA desde el transcript), C (PDF con el diseño de la cotización; confirmar si la «garantía de devolución» de Oribela es estándar: el manual no la menciona), y el panel «Plan del cliente». Prueba suelta `panelRoutes` «The service was stopped» (esbuild bajo carga): pasa sola.
  **Deals B (2026-11-03, HECHO, sin migración; necesita `ANTHROPIC_API_KEY` en Render):** botón «Redactar con IA» en la propuesta: lee el transcript GUARDADO y propone «lo que nos platicaste», «lo que analizamos», pautas y agencia (solo si se habló); NO toca precio ni piezas, NO guarda ni envía; el vendedor lo revisa. El prompt lleva las reglas del manual («lo que nunca debes hacer») y trata la llamada como dato. **SIN PROBAR contra la IA real:** desde la máquina de Samuel Anthropic contesta 403 (región); probar en Render (paso 5b.4b). Sin límite de usos (decisión de Samuel); el gasto NO se registra en créditos.
  **Deals C (2026-11-03, HECHO, sin migración):** PDF con el diseño de la cotización de Oribela (`server/proposalPdf.js`, pdfkit + Poppins; dependencias NUEVAS `pdfkit` y `@fontsource/poppins`; logo en `server/assets/nebu-owl.png`), adjunto al correo; botón «Ver PDF» en la propuesta. Sólo lleva lo vendido; secciones numeradas de corrido; **SIN garantía de devolución** (decisión de Samuel); pagos por transferencia bancaria o tarjeta (decisión de Samuel; el manual decía efectivo en oficina, ya no); la mensualidad de después de los 3 meses se renegocia. Si el PDF falla NO se manda el correo. El logo actual es el búho «sello» (aro roto), no el limpio de la cotización: cambiar `server/assets/nebu-owl.png` si hay uno mejor. La carpeta `public/Diseño sin título.PNG` (1 MB, sin commit) se puede borrar.
  **Plan del cliente (2026-11-03, HECHO; APLICAR `20240137_crm_plan.sql`):** UN panel por proyecto (`PlanPanel`) con web, sistema, anuncios, mejoras, capacitación y reporte/junta. Tres lugares, un solo componente: pantalla «Plan de clientes» (admin y vendedor; lista con puntos por pieza), tarjeta del dev en «Mis proyectos» (cerrada) y portal del cliente. Qué se vendió = propuesta (`crm_proposals.components`) al abrir el panel por 1ª vez; el CLIENTE sólo ve lo incluido y nada interno (la base filtra). Web/sistema: estado automático de Wyrd (por_iniciar → en_forge → publicado) + «entregado» a mano. Anuncios (outsource): proveedor interno, estado y nota visible. Mejoras: bolsa de 8 h/mes con horas registradas (admin y dev; aviso interno de $800 + IVA por 4 h extra). Sesiones y juntas: fechas que registra el admin. Escribe sólo admin (el dev sólo sus horas). NO se hizo el estado «redirigido» del diseño inicial (lo no vendido simplemente no se muestra al cliente).
  El check manual se detuvo en 6b: sin cliente con panel no se puede probar la publicación; (3) lo destraba.
- La idea completa del CRM (paneles, qué existe y qué no) vive en `CRM.md`. SIGUIENTE: bloque 2 según su «Orden propuesto»; espera ok de Samuel.

## 0. PLAN HASTA EL 31 Y ARRANQUE DEL SÁBADO (decidido por Samuel, 2026-10-25)

**REGLA DE ARRANQUE:** si Samuel dice «Qué sigue de QUEUE.md» y la fecha es **sábado 2026-10-31 o después**, NO seguir esta lista: se arranca con el
**rediseño del CRM de Nebu Studio** (sección 7). Es un bloque grande con muchas ideas, pero son conectores; Samuel espera sábado y domingo. Wyrd y el CRM siguen separados.
Antes del sábado (domingo 25 a viernes 30), «qué sigue» = el primer bloque sin tachar de esta lista. Una sesión por bloque.

**CIERRE DE SESIÓN 2026-10-25 (todo en `main`, último commit `dd6756b`; server 1587/1587, `tsc -b --force` limpio).** Hecho en código: bloques 2, 3 (a y b), 4 (B2 + pista por nombre, parche B) más «Ver filas» en Esquema, migraciones sólo de datos = aplicadas y resultado del editor SQL arriba del botón. **NADA de esto está medido en vivo salvo B2 (pasó).**
**SIGUE, EN ORDEN:**
- **A. CHECK CONJUNTO** (proyecto Pilates NUEVO, Ctrl+F5, confirmar `index-*.js` nuevo): (1) consola: líneas `Panel` (relevo) y `Módulos`; (2) reservar SIN cuenta → crear cuenta con ese correo y confirmarlo → «Mis reservas» muestra solo las suyas; cancelar; (3) `/clases` visible con sesión de cliente; (4) opciones sembradas o aviso `catalog.empty`; (5) edición rápida «cámbiale el título a Bandeja» en un panel de admin conserva `"mode": "admin"` y `/login` no cambia; (6) el chat no lista LoginForm; (7) «arregla las clases» con un nombre sin citar texto da pista `[Fix]`. **STOP si:** un cliente ve o cancela algo ajeno, hay UPDATE directo del cliente, aparece «Mi cuenta» en un sitio solo-admin, un módulo aparece en un proyecto viejo, o hay llave/token en logs. Mandar consola filtrada y solo el nombre del archivo SQL.
- **A'. CHECK CONJUNTO HECHO (2026-10-26, Pilates nuevo, `index-Af18h3wI.js`):** pasan 1–6 y 8 (módulos y relevo en consola; vínculo por correo; `/clases`; pista). El 7 no se probó. **MUNDO INESPERADO, SIN ARREGLAR (STOP):** `/admin/reservas` salió vacío y el arreglo del chat («Cambié 1 archivo: Reservas») no lo resolvió. Evidencia (zip): la página la escribió la IA (`adminPanels: {}`, sin módulo `admin-panel`: en admin se respeta la página de la IA) y su consulta pide `clases(nombre, fecha, hora)` y `clientes(nombre, email)`, pero NO existe tabla `clases` y la columna es `clientes.name`. La pista de `fixLead` encontró el archivo y la tabla pero no mira los `tabla(col)` anidados dentro de un `select`. **HECHO EN CÓDIGO (2026-10-26, opción C de Samuel), ESPERA CHECK en una generación completa:** (a) `fixLead` lee cada `.from('t').select('…')` de los archivos de la pista y avisa de tablas anidadas inexistentes y columnas que la tabla no tiene (con línea; `alter table add column` no cuenta como faltante); (b) relevo en admin (`ADMIN_KIND.takeover`): la página de admin que la IA escribe en ese pedido para una tabla que Wyrd sabe armar se sustituye; un conteo (`head: true`, tarjetas del Dashboard) ya no cuenta como panel ni se quita. Probado con el zip real: entra `Reservas` de Wyrd. Server 1590/1590, tsc limpio. Límite: el aviso del relevo en admin sale solo en consola (`[Panel] la IA escribió su propio panel de admin…`), no en el chat.
- **B. Bloque 5, Roles fase 2** (obligatorio antes de noviembre). **HECHO EN CÓDIGO (2026-10-26), sin medir en vivo:** 5a = la escritura de un rol es por ACCIONES (`crear`/`editar_campos`/`cambiar_estado`/`borrar`, funciones `wyrd_<rol>_<tabla>_<acción>`; comodín `"*"`; niveles `escribir_*`/`borrar_*` eliminados; `roleSpec.js`, probado en Postgres real). 5b = pedido de rol en el chat (`roleRequest.js` + `runRoleRequest` en el orquestador): la IA propone la especificación o pregunta, Wyrd valida sin IA y deja `<sello>_wyrd_roles_<rol>.sql` pendiente de «Aplicar». 5c (opción A de Samuel) = la zona del rol: módulo `role-panel` 1.0.0 (tabla + botones que SÓLO llaman a las funciones del rol), `rolePanel.js` (página `src/pages/roles/<Rol>.tsx`, `roles.ts`, `rolePanels` en el manifiesto, `App.tsx`), ruta `/<rol-con-guiones>` bajo `RequireRole` del rol, y cuentas 2.2.0 (`/login` lleva al rol a su zona; sin SQL nuevo). Server 1612/1612, UI 320/320, tsc limpio.
  **CHECK 2026-10-26 (Pilates `4fa54e70`):** ✓ pedir rol (resumen + Aplicar sin frase), ✓ una pregunta sin definición, ✓ rechazo de «ver y editar usuarios y roles», ✓ entrar a la zona de recepción. **SIN MEDIR:** cambiar el estado de una reserva (flujo de reserva del sitio roto, ver bloque 6f). **FLUJO CAMBIADO (opción A de Samuel, 2026-10-26), SIN CHECK MANUAL:** proponer el rol escribe SÓLO la migración (+ `rolesPending` en el manifiesto); tras Aplicar, el «sí» a la pregunta de la cola crea la zona (`applyRoleZone`; si aún no se aplicó, lo dice y sigue la pregunta). `id` con default y `created_at` se quitan solos de crear/editar. Server 1616/1616, UI 320/320, tsc limpio. **Al checar:** pedir un rol, NO aplicar → no hay página ni ruta; aplicar y decir «sí» → `/<rol>` existe.
  **5d DESCARTADA (Samuel):** quitar un rol (borrar o reasignar a sus usuarios) lo hace el desarrollador por el modal. **ESPERA CHECK conjunto con A'.** Límites: el pedido se detecta con `isNewRoleRequest` (frases tipo «crea un rol…»); sin enlace de entrada en el sitio (la persona entra por `/login`); un rol que cambia de especificación no quita permisos viejos (sólo agrega/actualiza).
- **C.** Bloques 6 (IA generativa: página de producto, tiempo, calidad, 3D, Pagos; Samuel trae referencias), 7 (Analíticas), 8 (Cobro), 9 (limpieza).
- **D. Sábado 31: CRM de Nebu** (regla de arranque arriba). El 1 de nov. 2026 es DOMINGO (Samuel dijo «lunes 1ro»): primer proyecto real queda pegado al CRM.
- **Notas sin tocar:** `/admin` y `/clientes` como logins separados en vez de `/login` general; Unsplash para Victor; si A (fase de investigación con IA para «arregla x») se reabre depende de las notas de Samuel desde el 1 de nov. (frase exacta, esperado vs. pasó, si ya sabía dónde estaba el problema). Límite conocido de la pista: no sigue importaciones y no ve las políticas que Wyrd crea directo en la base (`wyrd_public_read`). Ideas pedidas: elementos 3D (bloque 6e).

1. ~~Correos de formulario (E2)~~ **ELIMINADO del plan (Samuel, 2026-10-25):** los correos de formulario NO se instalan solos. Sólo se construyen si el dueño del negocio lo pide explícitamente (ej. «quiero correos cuando alguien se suscriba»); con volumen, mejor un resumen que un correo por mensaje. El acuse al visitante NO se hace (en tiendas lo manda Stripe/Mercado Pago). Con ver todo en /admin basta. El diseño en papel (sección 1, «DISEÑO DE CORREOS») queda guardado por si un cliente lo pide.
2. **Panel de cliente automático — C1+C2+C3 HECHOS EN CÓDIGO (2026-10-25). CHECK 1 (Pilates): salió vacío + `/clases` vacío con sesión de cliente. Causas: (1) nada vinculaba la reserva hecha SIN cuenta con la cuenta nueva (mi prueba PGlite lo tapaba con un `update` a mano); (2) la política de lectura pública era solo `anon`. ARREGLOS EN CÓDIGO, ESPERAN CHECK 2: `wyrd_vincular_cuenta()` (solo con correo confirmado de `auth.users`, solo filas sin dueño con ese correo; la llama el panel; módulo `client-panel` 1.1.0) y el barrido ahora crea/corrige `wyrd_public_read` para `anon, authenticated`. **Hallazgo del check 1: el panel que se probó era el de la IA** (`MisReservas.tsx` escrito por la IA, módulo `client-panel` sin instalar) y Wyrd se había apartado. **RELEVO HECHO EN CÓDIGO (2026-10-25, opción A):** en el panel de cliente, la página que la IA escribe EN ESE pedido para una tabla que Wyrd sabe armar se sustituye por la de Wyrd (otro nombre → se quita); una que ya estaba y no cambió se respeta; admin no cambia (`kind.takeover`, `plan.taken`, aviso `clientPanel.taken`). Samuel: NO hay check manual hasta terminar otro bloque; luego generar un proyecto NUEVO (el Pilates actual ya tiene la página de la IA de otro pedido). Con SQL a mano, la IA-página ya mostró sus reservas. Aparte, sin tocar: hay `/admin` y `/clientes` como logins separados en vez de un `/login` general (revisar).** Módulo `client-panel`, `src/utils/clientPanel.js` (comparte `planPanels` con admin), página `Mis <x>` en `src/pages/cliente/`, cancelar = función `wyrd_cancelar_<tabla>` (regla: estado no cancelado/terminado y fecha no pasada), personalización = página con colores del tema + huella. Regla nueva en Architect: la IA ya no planea «Mis reservas». Mundos abajo.
3. **Dos arreglos chicos:** (a) lista vacía (ej. `clases` sin filas) no debe bloquear el formulario de reserva; (b) edición rápida que pasa un sitio solo-admin a `clientes` (reabre el registro público).
   **HECHO EN CÓDIGO (2026-10-25), ESPERA CHECK junto con los demás:** (b) la edición rápida conserva la modalidad (`allowedKeepingMode`). (a) causa real: la receta de formularios bloquea el envío si la lectura falla y la IA creó `clases` VACÍA. Ahora: regla del Architect (sembrar en la MISMA migración las opciones con nombres que da el pedido, nunca tablas de reservas/mensajes/privadas), la receta distingue «cero filas» de error, y aviso en el chat `catalog.empty` (`emptyCatalog.js`, general) cuando el pedido deja vacía una tabla que lee una página pública.
4. **IA del modal que cambia/arregla archivos (NO la generativa):** hoy, ante «…arréglalo», contesta «el sitio compila bien, qué error ves» en vez de buscar el problema. Incluye el caso del check P1–P4: una edición rápida tocó
   `LoginForm` (módulo de cuentas, que la IA no debe escribir). **B2 CHECK PASADO (2026-10-25, Pilates):** la pista salió (`[Fix] pista… ReservaForm.tsx:91 · tablas: clases`) y propuso un seed en migración NUEVA. Aparte: migraciones sólo de datos cuentan como aplicadas, resultado del editor SQL arriba del botón, «Ver filas» en Esquema. El «sigue fallando en el publicado» era caché del navegador (la petición daba 200). **B2 hecho en código:** causa = atajo `AIOrchestrator` («fix_bug + compila → no hay errores»). Ahora `src/utils/fixLead.js` busca sin IA el texto citado en el código y lo que el SQL dice de las tablas que toca; con pista sigue el flujo normal con esos hechos, sin pista pregunta algo concreto (`orch.noLead`). **LoginForm (2026-10-25):** el «Cambié 3 archivos: LoginForm, manifest, Mensajes» era Wyrd cuidando sus módulos (+ el bug del modo, ya arreglado en el bloque 3): ahora `src/modules/` no cuenta como archivo cambiado en el chat. NO reproducido: que el login diga «Bandeja» tras la edición rápida; medirlo en el check conjunto («cámbiale el título a Bandeja» en un panel de admin y mirar `/login`). Con eso, bloque 4 CERRADO en código. **Decisión de Samuel (2026-10-25): parche B, NO fase de investigación con IA (A).** `fixLead.js` ahora también busca por NOMBRE (archivos y tablas que el pedido menciona) y da RLS/políticas/vacío de la tabla. Samuel anota fallos reales al usar Wyrd desde el 1 de noviembre; si se repiten, se reabre A (fase de investigación de solo lectura antes de planear, con tope de vueltas).
5. **Roles fase 2 (entra antes de noviembre):** el dueño pide un rol nuevo («recepción») y Wyrd lo valida sin IA, hace UNA pregunta y genera permisos y rutas. Detalle en sección 4. Lo primero: cambiar los niveles de escritura por acciones.
6. **Bloque «IA generativa: calidad de productos»:** Samuel trae el diseño y las referencias. Incluye (a) **página de producto**, (b) **bloque de tiempo** (pasos en paralelo, reparaciones que editan el punto, plan sin 15 recetas por archivo),
   (c) calidad de los sitios, (e) **elementos 3D** (pedido de Samuel 2026-10-25; diseño pendiente, Samuel trae referencias), (d) **pestaña «Pagos» en Ajustes** (Stripe / Mercado Pago: «conectado / falta», pegar o cambiar la llave; reutiliza el almacén del modal «Falta una llave»; la llave vive sólo en el servidor del proyecto). Antes de diseñarla, confirmar que el modal guarda las llaves de forma reutilizable.
   **(f) Chequeo GENERAL de los flujos cliente↔admin (nota de Samuel, 2026-10-26, proyecto `4fa54e70`):** no es sólo revisión visual. Reservar daba «Could not find the function public.crear_reserva(p_clase_id, p_fecha_hora)» (se arregló con el modal, `…fix_crear_reserva_signature`) y luego «no se encontró un cliente con esta sesión» con una cuenta de cliente real. Probar de punta a punta cada función que la IA escribe (firma, sesión, ficha enlazada).
   **(g) Mejora de la IA del modal de chat (sub-bloque):** no hace el cableado completo. Hoy hay varios logins (pie «Acceso», «Mi cuenta», y las zonas `/sub-admin` y `/recepcion` sin enlace: Samuel sólo llegó escribiendo la ruta). Un rol necesita dónde iniciar sesión: UN login. **REGLA de Samuel (2026-10-26): sólo `/login`.** Los enlaces «Acceso» (→ `/admin`) y «Mi cuenta» (→ `/cliente`) que Wyrd pone (`ensureAccessLinks`, Bloque B) NO deben existir a menos que se pidan explícitamente. **6A+6B+6C HECHOS EN CÓDIGO (2026-10-27), ESPERAN CHECK:** 6C = un solo «Acceso» en el MENÚ a `/login` (sitios viejos se dejan). 6A (A2+A3) = `rpc` contra firmas (obligatorios, sobrecargas, `drop function`; páginas sin tocar se revisan si hay migración), guard de ficha (`fn-no-ficha`, blando: repara con IA, nunca borra la función), y chequeo contra la BASE REAL en Seguridad (`rpc_mismatch`/`rpc_missing`/`fn_no_ficha`, avisos que no bloquean). 6B = `wiringCheck.js`: página sin enlace entrante → se conecta al menú (o se dice en el chat). Server 1638/1638, UI 320/320, tsc limpio. **El zip `pilates (1).zip` NO era el proyecto `4fa54e70`** (otro, con `reservar_clase`): la causa exacta de aquel fallo sigue sin reproducir; si vuelve, mandar el zip nuevo. **A1 (Wyrd escribe la función de reserva desde una plantilla) queda como bloque aparte.**
   **6D (diseño en el doc «Diseño de 6D», A+C decidido) — 6D-1 entregas 1a+1b HECHAS EN CÓDIGO (2026-10-27)** (publicar cambia el Wyrd que se mide): paso 2 del asistente acepta PDF/imágenes (`materialFiles.js`), se leen una vez antes del brief (`AttachmentReader`), ficha de marca validada contra el texto (`brandSheet.js`: HEX sólo si está escrito, colores fijan principal/acento, letras de paga→gratis Gotham→Montserrat y Avenir Next→Nunito Sans, aviso en el mensaje final), letras de marca por la línea `- fonts:` de «User overrides» (el tema se regenera), archivo ilegible detiene y dice cuál. Server 1652, UI 334, tsc limpio. **Desviación:** la ficha vive en DESIGN.md (no en site.json; no hace falta aún). **6D-0 hecho en versión mínima (2026-10-27):** 3 corridas en el Wyrd publicado sin 6D-1 (Priority 15 min, Papachoa 11 min (R2: con HEX, sin material), VSMX 20 min (R2: con HEX); ninguna preguntó); capturas en Documents/6D-0 Capturas (antes+después; Priority y VSMX SIN migraciones aplicadas a propósito), sólo se guardan capturas y tiempos, la CALIFICACIÓN queda pendiente para después de 6D-3 y 6D-4 (antes vs después). **Check 6D-1 Priority (2026-10-28) OK:** letras Montserrat+Nunito Sans, aviso de sustitución en el chat, lema en el encabezado. **1d HECHA (2026-10-28, falta check):** se quitó la pregunta «¿fotos o vídeo propios?» del paso 3; las imágenes del paso 2 llegan al panel de fotos de la dirección (sin papel, para que se lo ponga) y marcan hasMaterial. **En 6D-2 volver a ver si la otra idea (preguntar las fotos antes de generar) es mejor.** **R0 (medido 2026-10-28, sin cambiar código):** prompt por paso de Priority ≈ reglas 16,084 + DESIGN.md 6,951 + nota de dirección 7,288 + contratos de piezas 5,588 + UI/UX hasta 2,500 (+6,174 si hay backend); hallazgo 14 corregido: con pestaña oculta la revisión visual NO se salta, queda pendiente y corre al volver (falta avisarle al usuario); lint en Priority: 2 draft-label. **R0 cerrado:** hallazgo 1 CONFIRMADO en consola (UI/UX devolvió Insurance/«Minimal Swiss» = Inter con @import, contra Montserrat+Nunito del proyecto; contexto del Architect 23,461 caracteres). **R1 HECHA EN CÓDIGO (2026-10-28, falta check):** con DESIGN.md, `getContext` devuelve solo la ficha (sin UI/UX Pro Max); sin DESIGN.md igual que antes; no se tocan tablas ni la skill. **R2 HECHA EN CÓDIGO (2026-10-28):** D1 (Nosotros = borrador honesto, sin historia inventada), D3 (`factReview.js` + `reviewFacts`: una llamada Haiku por generación reescribe frases con datos sin respaldo; falla en silencio) y hallazgo 4 (se quitó la contradicción «hecho con cuidado»). Por pedido del usuario (2026-10-28) NO hay check manual por entrega: se hace R1→R8a y luego UN check conjunto (1d, R1, R2…). **R3 HECHA EN CÓDIGO (2026-10-28):** hallazgos 7 (Suiza sin columna de datos si no hay), 8 (GiantHeadline 1.3.0: tope de alto ~60 %), 10 (crédito de foto de banco sólo en el pie), 11 (GlowBehind sólo cinematográfica, MonoLabel fuera de la orgánica) y 17 (planificador sin contradicción de pasos). **Pendiente de R3: hallazgo 9** (prohibidos por dirección sin lint: va con R8b/6D-4). **R4 y R5 HECHAS EN CÓDIGO (2026-10-28):** R4 = el aviso de revisión visual pendiente sale en el mensaje final; R5 = las direcciones ya no exigen la receta de portada animada, el ejemplo de portada ya no es centrado sobre slate-950 y la dirección manda cuánto se mueve el sitio. **R8a + hallazgo 16 HECHAS EN CÓDIGO (2026-10-28):** Inter/Space Grotesk se respetan si la ficha de la marca las nombra (lint); «Only real ones» quitado de las 5 direcciones; película de escenas solo con pedido o 3 fotos propias; geométrica sin volver gris la foto del cliente; el precio ya no descarta la dirección que propone la IA; tercera letra decorativa de la marca permitida. **No hechos de R:** hallazgo 9 (prohibidos por dirección con lint), #19 (variar composición/letra y no solo claro/oscuro) y R8b/R6/R7 (van con 6D-3/4/5). **DECIDIDO (2026-10-28): el check de R (y de 1d) se pasa al FINAL de 6D: un solo check conjunto que revisa todo (6D-1, 1d, R1…R8a y lo que sigan 6D-2…6D-5), no uno por entrega.** **U0 (solo lectura, hecho):** DB y CSV de UI/UX coinciden en primary/secondary/fondo/texto/borde; el acento difiere en 4 de 5 giros (DB lo oscurece por contraste); la DB tiene 161 giros de colores y el CSV 96. **Falta:** el check conjunto final de 1d + R1…R8a (Priority, Papachoa, VSMX + Crumb and Hearth sin cambios); **1c** = colores medidos de píxeles sacando las imágenes que el PDF ya trae (opción D: lib de PDF en JS puro, verificar que no arrastre binarios nativos; ≤20 imágenes a ~100 px; lo ilegible cae a preguntar), clasificación del kit y aviso de `.ai`/`.psd` (el rechazo del modal ya está). **6D-2 HECHA EN CÓDIGO (2026-10-28), ESPERA el check conjunto final:** pantalla de preguntas ANTES de la de estilos (búho grande a la izquierda, preguntas al centro; `QuestionsScreen`): de 0 a 5 preguntas (Haiku, solo con idea+material), cada una con 3 respuestas (la 1.ª «recomendada») y «Otra respuesta», SIN saltar. Las respuestas entran al prompt del brief (cambian qué estilos se recomiendan) y a «User overrides» de DESIGN.md; sin preguntas o si la llamada falla se va directo a estilos. No se preguntan letras/colores/fotos/estilo. Server 1672, UI 343, tsc limpio. Fotos: opción 2. **6D-3 HECHA EN CÓDIGO (2026-10-28), ESPERA el check conjunto final:** el brief decide por negocio protagonista de la portada, firma (con su origen), función (solo `lead_form`/`whatsapp_order`/`catalog`/`contact_only`) y secciones (R7); lo que Wyrd no construye (cotizador, asesor IA, pagos) sale en el mensaje final y DESIGN.md prohíbe prometerlo. Se contrasta con lo subido (foto del cliente sin fotos → texto grande). Nuevo bloque `## Composition` en DESIGN.md (`briefComposition.js`); las firmas del catálogo (grano, cursor, intro, titular gigante, etiqueta mono) solo se ofrecen si la firma las declara (proyectos con DESIGN.md viejo no cambian); el Architect usa `Sections` en vez del set genérico. Server 1683, UI 347. **Límite:** el texto de las direcciones (`directions.js`) aún puede pedir grano/etiqueta mono en prosa; va con 6D-4/R8b. **6D-4 partido en 4 (decidido 2026-10-28): 4a → 4b (R8b + portadas por protagonista) → 4c (direcciones nuevas + letras) → 4d (prueba de corte, un check). 4a HECHA EN CÓDIGO:** la pantalla de estilos muestra «Propuesta 1/2» (sin nombres de dirección, sin «ver otras», sin «Recomendada»), siempre 2 (la 2.ª, si nadie encaja, es la más distinta no bloqueada por el fondo) y la firma una vez arriba («Tu firma: …», omitida si no hay). Esperas guardadas antes del cambio pueden mostrar 1 tarjeta. **4b partido en 3 (decidido 2026-10-28): 4b-1 portada (HECHA EN CÓDIGO), 4b-2 formas de sección, 4b-3 números/prohibidos/reglas de caso.** 4b-1: 8 formas de portada (ancho completo, a un lado, producto recortado, texto grande, intro, herramienta funcionando, titular junto a la oferta, bloque de color); el código calcula las PERMITIDAS (`heroForms.js`: protagonista+fotos+función+firma), la IA elige una por propuesta (`hero_form` en el brief), el código verifica y fuerza formas distintas (si elige una no permitida, la permitida que no tiene la otra); la miniatura dibuja esa forma; DESIGN.md lleva `Hero form` y la nota del constructor usa ESA regla en vez de la fija de la dirección (proyectos viejos sin esa línea no cambian: no hizo falta la v2 de las direcciones en 4b-1, entra con 4b-2/3). Lint `hero-form` (heurístico, entra en la UNICA reparación de dirección que ya existía; no hay tope global de reparaciones todavía: va con el bloque 8): si no queda y lo construido es otra forma permitida → se corrige DESIGN.md; si no → aviso en el mensaje final; cada desajuste en consola `[Portada] desajuste … esperada X · detectada Y`. «Producto sin fondo» = foto con papel «product» en PNG/WebP (no se mide transparencia). Server 1698, UI 356. **4b-2a HECHA EN CÓDIGO (2026-10-28):** caja común de 17 formas de sección elegidas por la FORMA DEL CONTENIDO (no por el nombre de la sección; `sectionForms.js`); direcciones **v2 formal** (`CURRENT_VERSION = 2`: conserva letras, tema, portada, lint y menú/pie; pierde la forma fija de cada sección y trae el orden de preferencia; proyectos `@1` intactos); el Architect asigna `form` a cada paso de `src/components/sections/` (o «free»), el Implementer lo recibe como `SECTION FORM`, el código revisa el ritmo del plan (nunca más de 2 seguidas; UN reintento del plan, si insiste se construye igual) y deja `[Formas]` en consola. **4b-2b HECHA EN CÓDIGO (2026-10-28):** el constructor deja `/* form: <id> */` (o `free — qué es`) al inicio de cada sección; el lint compara con la forma planeada (`section-form`: entra en la única reparación de dirección; si no queda, se queda la forma construida y se anota); sin marca solo se anota; al final DESIGN.md recibe la tabla «Section forms» (planeada y construida, formas libres con su descripción) y la consola dice `[Formas] forma libre…`, `desajuste…` y `racha construida…` (el ritmo de lo construido solo se anota, no se repara). Server 1712, UI 357. **ESPERAN el check final de 6D** (4a, 4b-1, 4b-2a, 4b-2b juntos; mundos: Priority con «Cómo trabajamos» en pasos en línea y las 5 áreas en bandas con su ilustración; una sección fuera de la caja sale libre sin bloquear; ningún sitio repite la misma forma 3 veces; Crumb and Hearth `@1` sin cambios). **4b-3 HECHA EN CÓDIGO (2026-10-29):** los «números sin respaldo» ya existían (`unstatedClaims` + `factReview`), no se tocaron; nuevo lint `rounded` (esquinas redondeadas prohibidas en editorial y geométrica, solo direcciones `@2`; se apaga con `- radius:` en User overrides). Server 1713, tsc limpio. Quedan los prohibidos que no se pueden medir (íconos en círculos, vidrio apilado) como «solo guía». **4c-1 HECHA EN CÓDIGO (2026-10-29):** la v2 pasa de 10 a 22 parejas de letras (las 2 de cada dirección `@1` siguen en los índices 0 y 1); `font_pair` ya no es solo 0|1 (brief, propuesta y prompt listan todas). Inter/Space Grotesk siguen prohibidas salvo que la marca las nombre. Server 1714, UI 357, tsc limpio. **4c-2 (decidido por Samuel 2026-10-29, opción A, en orden):** 4c-2a HECHA EN CÓDIGO: fondo claro/oscuro = pedido > fondo de la ficha de marca > dirección (`brandBackgroundOf`, Editorial puede ir oscura = «lujo de cine»); `pure-bw` no aplica si el negro/blanco puro está en la paleta de la marca (VSMX). Server 1716, tsc limpio. **4c-2b HECHA EN CÓDIGO (2026-10-29):** dirección `warm-institutional` (Institucional cálida: Montserrat+Nunito Sans, blanco, ilustración de línea, sin sombras ni degradados; plan B sin gente de stock; registrada en brief, firmas, i18n, medios y fondo claro); hereda la v2 por el mismo bucle (su v1 nunca la usa un proyecto). El catálogo ofrece 6; Geométrica cambió su pareja Montserrat por Poppins para no repetir titular. Server 1716, UI 357, tsc limpio. **4c-2c HECHA EN CÓDIGO (2026-10-29):** dirección `handmade-tender` (Hecha a mano y tierna): fondo = tinte saturado del color de la marca (nunca crema+serif), Fredoka/Baloo 2 + Nunito Sans/Figtree, Caveat como letra de acento en el rol `font-mono` (carga completa: `mono.full`), sin sombras ni degradados; lints nuevos `accent-font` (font-mono en h1-h3/p) e `invented-drawing` (svg inline con trazado largo o 3+ paths; heurístico, puede dar falsos positivos); sin `svg-illustration` en medios. Catálogo = 7 direcciones. Server 1717, UI 357, tsc limpio. **4c-2d HECHA EN CÓDIGO (2026-10-29):** dirección `street-maximalist` (Callejera: Archivo Black/Oswald, mayúsculas gigantes, color saturado, collage de producto; prohíbe pasteles, stock y estampados/frases de otra marca). **Puerta:** `assets.requiresStrongMaterial` + `hasStrongMaterial` (2+ fotos con papel `product`); sin eso ni se ofrece ni se le lista a la IA. Los estampados NO tienen señal todavía: entran con el papel «ilustración» de 6D-5. Catálogo = 8 (7 sin material fuerte). Server 1718, UI 357, tsc limpio. **4c COMPLETO.** **6D-5 HECHA EN CÓDIGO (2026-10-29), ESPERA el check conjunto final:** `/api/images/search` sortea la página (1-3) y deja fuera las fotos de Unsplash que el usuario ya tiene en sus otros proyectos (`usedPhotoBases`; si quedan <3 nuevas se permite repetir); papel nuevo «ilustración» (puerta de Callejera: 2+ `product` o 1+ ilustración); aviso «foto(s) de stock provisionales» en el mensaje final (solo las que quedaron en el sitio). **No hecho:** marca de provisional en un panel de Wyrd (no hay panel de fotos de stock) y palabras sacadas del concepto (ya vienen del brief). Server 1720. **Despliegue (2026-10-29): todo 6D está en `main` hasta `781bd79`; Render sirve ese commit (`/api/health`).** **6D-L1/U1 y L2 HECHAS EN CÓDIGO (2026-10-29) y subida a main, esperan la prueba de corte (4d):** Taste Skill (MIT, commit `12af471`) importado como datos con `scripts/importTaste.mjs` → `src/data/taste/` (+ licencia). Nuevo proyecto ya NO lee `colors` ni llama `decideBusinessTypes` (tablas intactas para proyectos viejos): 3 paletas de Taste por ánimo del pedido (`tastePalettes.js`). Letras: +22 parejas de Taste en la lista v2 (51 en total, mismo filtro; no existía U3 en código, la lista única es esta). Direcciones sin cubrir (9) entran al brief solo como tono (`tasteTones.js`). L2: 4 formas de portada nuevas (`photo_mosaic` ≥4 fotos, `sentence_strip` 1 horizontal, `index_list`, `quiet_column`); `pinned-stage` y `artefact` no entran (sin pieza que las sostenga). Server 1725, tsc limpio. **UI de elección (2026-10-29, sin check):** pantalla de preguntas con tarjetas, avance y botón fijo; miniaturas con fotos del grupo asomando bajo la portada; tarjeta = «Propuesta N · etiqueta corta» (`direction.mood.*`); «Tu firma» → «Lo que hará único tu sitio»; el `why` del brief se pide sin nombres de letra ni jerga. Aparte: la primera generación ya no se contesta como pregunta (`firstBuildNeverQuestion`; falló con «Pizzería en Puebla»), y se quitó el paso 3 del modal. Pendiente medir: tokens (A: logs de una generación). **Check pizzerías (2026-10-29): OK** (paletas y fotos distintas, se ven únicas). Elección: sin descripción ni «lo que hará único tu sitio», solo miniatura + «Propuesta N · etiqueta». **PENDIENTE, NO BLOQUEANTE:** las miniaturas siguen sin ser fieles a lo generado; opción B = compilar la portada real con el estilo elegido (2 compilaciones extra, ~1 s c/u) y mostrarla. Tokens medidos en 1 generación de pizzería: ≈340k entrada (76 % caché) + 31k salida ≈ $0.78 a precio de lista; las 9 reparaciones por archivo son ≈39 % del costo. **Tokens B (2026-10-29, sin check):** las 31 infracciones de la pizzería = 18 promesas inventadas (`unrequested-claim`), 7 `fact-block`, 4 `hand-color`, 2 de rejilla; las reparaciones de dirección ahora van a Haiku y GLOBAL_NEVER prohíbe promesas no dichas. No hecho: arreglo automático de `hand-color`/`fact-block` (necesita elegir el token; riesgo). Medir en la próxima generación: líneas `[lint] … encontrado` y `fixBatch model=`. Hallazgos aparte sin atender: 4 fotos rotas de escenas del kit, créditos de foto encimados en celular, contraste 3,55–4,07. **Antes del check final (2026-10-29, sin check):** (1) `resolveComposition` exige imagen con papel «logo»/«illustration» (`materialRoles`; al proponer una sin papel cuenta, al armar no); (2) BrandPhoto 1.4.0 con bloque de color si la foto falla, créditos de foto en una sola línea que envuelve (regla del prompt) y texto suave/principal ≥4,5:1 también sobre la superficie teñida (fondo ±6); (3) banco del brief sin fotos de gente si la dirección (orgánica, institucional, callejera) o el pedido/material/respuestas lo piden (`withoutPeople`, mín. 3 fotos). Las 4 fotos «rotas» cargan bien desde aquí (200 a 640/1200/1920 px): probable red del navegador. Server 1732, UI 357. Aparte: package-lock resuelve 248 paquetes desde registry.npmmirror.com. **Siguen:** 4d (prueba de corte = check de 6D: VSMX con brandbook y tienda de vapes sin material) · luego push. **6D-P · P1 «la ficha manda» HECHA EN CÓDIGO (2026-10-29), espera tu verificación; P2 y P3 NO abiertos:** nuevo `clientSheet.js` lee `## Ficha del cliente` de DESIGN.md; con «sin menú»/«sin pie» en Reglas obligatorias o No hacer, el Architect cambia esa obligación y `missingRequiredPaths` deja de pedir/reinyectar Header o Footer; los «Textos exactos» entran al contexto como «no reescribir». Sin ficha, la petición del Architect sale idéntica byte a byte. Server 1732, UI 366, tsc limpio. El chat de solo preguntas no lee DESIGN.md (la edición sí); queda fuera. **6D-P · P2a HECHA EN CÓDIGO (2026-10-29), espera tu verificación; P2b NO abierto:** preguntas de dos tipos («elegir» como antes; «dato» = campo libre + «No tengo / no mostrar», que entra a User overrides como «NOT PROVIDED… do not invent it»), línea de porqué, la clave primero y marcada, el filtro deja pasar «fotos de gente usando» (sigue bloqueando letras, colores y fotos del producto), no pregunta por Klaviyo/Mailchimp, y recibe el material completo (120,000, antes 9,000). Server 1739, UI 367, tsc limpio. Sin Q5. Subido junto con P1 (`c6e9a0c`). **6D-P · P2b HECHA EN CÓDIGO (2026-10-29), NO conectada al flujo (opción A; se conecta en P3 con la pantalla):** `sheetRefiner.js` (prompt, parser, las 7 reglas del código, texto de `## Ficha del cliente` con los títulos que lee P1) y `DesignBriefService.refineSheet` (Sonnet, material completo, tokens en `[Ficha]`; falla en silencio). Tests con extractos mínimos escritos a mano (no los PDFs reales). Límites: reglas 4–6 solo atrapan patrones conocidos (crédito de agencia en la misma línea o la anterior, Fase/NEBU/Claude, «colocar aquí»); la regla 1 no revisa «texto entre comillas del cliente» fuera de Textos exactos; el link ilegible se pregunta sin nombrar el sitio. Server 1749, tsc limpio; UI 364/367 con 3 de `wyrdDialog` inestables (pasan solos). **6D-P · P3 HECHA EN CÓDIGO (2026-10-30), ESPERA el check de Priority (E1–E12 / F1–F8 del doc):** pantalla «Tu Prompt» (`SheetScreen`, ES/EN) entre las preguntas y los estilos, para todos (opción A): origen por línea, contador de propuestas por revisar, editar/confirmar/quitar, Pendientes llenos → Datos, vacíos → no salen; espera con búho. La ficha aprobada va al prompt del brief, su Estructura reemplaza `Sections`, DESIGN.md recibe `## Ficha del cliente` (viaja en la espera guardada) y cuenta como «dicho» para el lint de promesas y la revisión de hechos. «Nosotros» solo con hechos reales (prompt). Si la llamada falla: aviso y sigue con la descripción. Server 1749, UI 377, tsc limpio. **Sin medir nunca contra el modelo real:** JSON de Sonnet, tokens y segundos de la llamada (`[Ficha]` en consola). **FIX-P HECHO (2026-10-31), antes del check:** la regla 2 mira todas las secciones (una línea cliente/archivo con dato sin fuente pasa a propuesta y la regla 3 la quita), cifras completas con su palabra y teléfonos por dígitos, y un correo/URL del material con dominio sin el nombre del proyecto va a Pendientes como «¿Este contacto es tuyo? <dato>» (por eso `somosburo` ya puede aparecer en Pendientes: E6 lo acepta ahí). Sin nombre de proyecto no actúa. Server 1756, UI 377, tsc limpio.
   **6D-Z · Z1 (2026-10-31) HECHO, sin check propio:** la ficha aprobada abre `data` (formulario que capta datos) y solo sus Hechos, con la frase que promete, abren entregas/pedidos/pagos/reservaciones (`sheetStatedKeys`, `sheetHasDataForm`). Tests `server/z1Ficha.test.js` con el DESIGN.md real de Priority. Sigue Z2. Nota: `pipeline.smoke` (import de AIOrchestrator) roza el tope de 5 s en la suite completa; pasa solo.
   **6D-Z · Z2 (2026-10-31) HECHO:** cada imagen del paso 2 trae su papel (Que Wyrd decida / Logo / Solo de inspiración / Otro; PDF fijo «Documento»); Wyrd decide con la línea `KIND:` de la misma lectura de visión (SVG por nombre; PNG con alfa como pista; duda = ilustración). Tope 12. Sale el panel de fotos de las propuestas; el logo llega a DESIGN.md y a `site.json`; inspiración nunca se publica. Nuevos: `materialRoles.js`, `DesignBriefService.z2.test.ts`. `pipeline.smoke` con tope de 30 s. Quedan sin uso `ClientPhotosPanel` y `readUntaggedPhotos`.
   **6D-Z · Z3 (2026-10-31) HECHO (opción B, solo la línea):** DESIGN.md trae `Primary button:` según la función (lead_form → `#contacto`, sin WhatsApp si no hay número; whatsapp_order → WhatsApp; contact_only → contacto; catalog sin regla). Si la ficha ya dice a dónde va el botón principal, no se añade. En el refinador, CTA/FAQ/SEO/URL/PDF y otras siglas ya no son nombre propio (GNP sí). Sin revisor del Hero: que el modelo la respete se mide en G5.
   **6D-Z · Z4 (2026-10-31) HECHO:** el mensaje final solo dice lo que pasó. Causas reales (no las del doc): «productos de ejemplo» = `areas.ts` leído como catálogo (ahora `openDrafts` lo suelta si todos sus nombres están en la ficha); «4 fotos de stock» = el servidor contaba `DESIGN.md` (ahora `siteFileContents` lo excluye); «dime tu logo» = solo miraba `site.json` (ahora `logoShown` mira también Header/Footer). Fixtures del zip en `server/fixtures/priority/`. Pendiente aparte: la búsqueda de fotos (`exclude`) también lee `DESIGN.md`.
   **6D-Z · Z5 (2026-10-31) HECHO (opción A):** la vista previa arranca sin avisos de datos pendientes: el botón pendiente se oculta (como publicado, `data-pending-cta` en SiteFact) y el texto pendiente pierde el punteado. Botón «Ver lo que falta» en la barra (solo si hay pendientes) manda `set-pending` al iframe (`PREVIEW_CLIENT_SCRIPT`). Publicar avisa igual. Sin probar en navegador real: se ve en G7.
   **6D-Z · Z6 (2026-10-31) HECHO:** red del refinador, vuelta 2: A texto exacto con etiqueta o en renglones (`unlabel`, ventanas de 1-4 segmentos, restituir solo si cubre ≥80 % del texto) · B «7. …» no es cifra · D sin `**` · E «sin menú» solo como cláusula completa + `Layout.tsx` sin `<Header />` (`layoutWithoutHeader`) · F «no sé/no entendí/no» = vacío · G espera con búho 220 y texto legible · E1 `answeredByMaterial` (4 raíces en 3 renglones) + prompt. Los 7 textos de Servicios son los del log del check. **Z1–Z6 cerrados; 6D se cierra tras la 2.ª generación de Priority (G1–G10).** Corrección: en Z4 `server.js` no se había commiteado (se subió aparte).
   **DECIDIDO (Samuel, 2026-10-26): UN solo enlace a `/login`** (no «Acceso»→`/admin` ni «Mi cuenta»→`/cliente`). Tocar `src/utils/accessLinks.js` (`ensureAccessLinks`, cableado en `withAppRoutes` de `AIOrchestrator.ts`) y sus pruebas (`server/partB.test.js`).
7. **Ajustes → Analíticas funcional:** hoy el panel no funciona del todo (estado SIN revisar; primero ver qué hay y qué falla). Diseño pendiente.
8. **Cobro (bloqueante para lanzar):** contar caché y cobrar el brief con la generación; comprar créditos; tope global de reparaciones por generación. Está al final y es lo MÁS probable que no quepa: si no cabe, decirlo el viernes.
9. **Limpieza chica:** borrar fila `cuatre.net` en Ajustes → Dominio de Pilates y `node scripts/domainAssign.mjs revoke cuatre.net`; correo de la empresa como admin de Cloudflare; leer términos de Cloudflare sobre registrar a nombre de terceros.

**Riesgo declarado:** son 9 bloques en 6 días y el CRM empieza el sábado sin importar lo que falte. Orden en el que se cae lo que no alcance: 8 (cobro) → 7 (analíticas) → C3 del bloque 2 → 6 → 5. Lo que se caiga pasa a la sección 4 con fecha de noviembre.

**Decidido NO antes del 31 / fuera:** ensayar migraciones en una copia (bloque grande, noviembre o después) · módulo de tienda (ELIMINADO) · Wyrd en móvil (ELIMINADO, no va a existir) · cumplimiento legal (sección 9, anotado) ·
**D2** (página que se cae: ya construido y medido; seguimiento pasivo, se mide cuando ocurra una caída real) · pendiente de check: **Unsplash para Victor** (crear un proyecto sólo para esto y mandarle las pruebas; ver sección 2).
Checados por Samuel el 2026-10-25: base de datos, Publicar = vista previa, galería, fotos y mapa, K5 con WhatsApp real, paleta (casi todo).

---

## 1. AHORA

- **Check C ✓ (2026-10-23, `index-BQf3I3vc.js`):** Galería en `admin` → «que cada cliente pueda tener su cuenta» → manifiesto `"mode": "clientes"`, `sql: applied`,
  ruta `/cliente`, Render `registro público permitido (confirmado)`, sin pregunta. Samuel vio que en el publicado ya se navega escribiendo rutas en la barra (posible
  confirmación del plan B del 404; falta probar `/login` directo).
- **Mecánico del bloque de correo HECHO (2026-10-23, `4a6df49`), check manual APLAZADO por Samuel:** quitado Vincular/Eva (servidor, Roles, textos, 2 archivos); `formRegistry`
  acepta `p_email`/`p_nombre`; panel de cliente vacío = «Aún no tienes reservas.» (receta). Al checar (proyecto NUEVO con reservas): Roles sin «Vincular»; `site.json` con
  `campoCorreo/campoNombre` rellenos en el `reserva-…`; panel vacío con el texto nuevo (depende de que la IA siga la receta). Prueba `wyrdDialog.test.tsx` falla 3 en la corrida completa y pasa sola (sospecha: carga).
  Sigue: panel de mensajes en solo-admin, y después correo con Resend (A + B acordados).
- **Panel de admin automático P1–P4 HECHO EN CÓDIGO (2026-10-23), CHECADO ✓ el 2026-10-24 (ver abajo):** módulo `admin-panel` (`useAdminTable`, `<AdminTable>`),
  `src/utils/adminPanel.js` (página por formulario, `forms.ts`, `<sello>_wyrd_roles_admin.sql` sólo si la tabla no tiene ya política sólo-admin), lint/personalizada/quitar
  con pregunta, CSV. Mundos y límites en el resumen del 2026-10-23 (chat). **Bug viejo encontrado, SIN arreglar:** una edición rápida (`withModules(…, new Set())`,
  AIOrchestrator ~l.4600) pasa un sitio solo-admin a `clientes` → el siguiente Publicar reabre el registro público. Reproducido con `materializeModules`.
- **Check P1–P4 ✓ (2026-10-24, Samuel):** Mensajes.tsx + forms.ts, `"mode": "admin"`, Aplicar, Roles, `registro público apagado (confirmado)`, tabla y CSV en vivo. **Mundo inesperado SIN resolver:** al pedir
  «en Mensajes, cámbiale el título a Bandeja» el chat dijo «Cambié 3 archivos: LoginForm, manifest, Mensajes» — `LoginForm` es del módulo de cuentas (la IA no debería escribirlo). Aclarado: el login también dice «Bandeja» (la edición rápida cambió de más). Samuel lo aplaza: va con la mejora de la IA que modifica/arregla archivos, no con la generativa. Consola ✓: `accounts` y `admin-panel` instalados sin IA.
- **Check mecánico del correo ✓ (2026-10-24):** sin «Vincular»; `site.json` con `campoCorreo: p_correo`, `campoNombre: p_nombre` (la IA usó `p_correo`); panel vacío «Aún no tienes reservas.».
  **DISEÑO APROBADO, se construye DESPUÉS del flujo de correo: panel de cliente automático** (como el de admin). «Mi cuenta» en el menú puesto por el módulo, `useMisRegistros`/`<MisRegistros>`,
  `/cliente` por defecto, datos internos en tabla aparte + guard por nombre. Partición: C1 lectura (acceso, ficha, pieza, página, regla), C2 acciones con comprobación de propiedad, C3 personalización + lint.
  Motivo del orden: «Crear cuenta» debe traer el correo de confirmación. Bug de edición rápida: Samuel dice que en vivo funcionó; pendiente confirmar el caso exacto.
- **CIERRE 2026-10-25 · CORREOS DE CUENTA Y DOMINIOS (commits `2ab59a4`…`bb00b04` + el del logo PNG; ver `git log`).**
  ✓ **Checado:** E1a (SMTP + plantillas por Resend, llave `wyrd-<ref>` por proyecto, NO guardada en Wyrd); F0 (token, 21 zonas, DNS escribible, precios); F1 (asignar dominio por proyecto: `forge_domain_grants` + `scripts/domainAssign.mjs`; `rawpaw.mx` rechazado sin escribir);
  F2–F4 con compra real: `pilatesbynebu.com` (10.46 USD) comprado, conectado (Vercel `verified`), abre con candado, `www` redirige, DNS = sólo A + CNAME `wyrd:site` sin proxy, correo sale de `noreply@pilatesbynebu.com`.
- **✓ CHECADO por Samuel (2026-10-25, check único):** cuentas 2.1.0, estilo Nebu del correo, notas de Publicar/Dominio y logo PNG: todo correcto. Lo que se hizo:
  (1) **cuentas 2.1.0:** «Crear cuenta» sólo con `"mode": "clientes"` + disparador `wyrd_assign_cliente_on_confirm` (rol `cliente` en la 1.ª confirmación; migración `…000002_wyrd_accounts_signup.sql`, los proyectos viejos la reciben como pendiente) + recuadro «Revisa tu correo» tras pedirla;
  tras pedirla el formulario desaparece y queda la tarjeta (como al enviar un formulario). (2) **Correo con estilo Nebu:** editor simple (título, mensaje, botón, aviso, colores, pie) + «Avanzado (HTML)» + vista previa (`src/utils/accountEmailDesign.js`); no pisa plantillas personalizadas al reintentar.
  (3) **Notas del check de dominios:** Publicar muestra el dominio propio (y «Conectando al nuevo dominio…»); Ajustes → Dominio con «ya tiene dominio propio» y lo demás plegado; «verificando» en Correo se revisa solo cada 10 s; `<Working>` (cuadritos + texto que late) en Correo/Dominio/SQL/Esquema/Páginas; (4) **logo del correo:** se elige de Código → Archivos o se sube (sin escribir direcciones); al guardar, si es WebP se crea una copia PNG de 96 px en `<proyecto>/email-logo/` (Outlook de escritorio no muestra WebP) y la pantalla lo explica.
- **Límites y abiertos:** `.uk/.us/.ca` piden datos extra del registrante → **decisión de Samuel: NO se van a comprar, no se construye**; hoy se avisan sin intentar; `.mx` sin probar (precio 30.70 > tope 15); la dirección `…vercel.app` sigue abriendo (no hay redirección por API); renovación automática de dominios APAGADA (renovar a mano); leer términos de Cloudflare sobre registrar a nombre de terceros antes del primer cliente;
  cuenta de Cloudflare es personal → agregar correo de la empresa como admin; las rutas nuevas de `server.js` (correo, dominios) sólo se prueban por las piezas (`server/accountEmail*.js`, `domain*.js`); el log `cambiaron sin escribirse` ya no avisa `*_custom_contents` ni `custom_oauth_max_providers` (efecto de Supabase). Limpieza pendiente: borrar la fila `cuatre.net` de Ajustes → Dominio de Pilates y `node scripts/domainAssign.mjs revoke cuatre.net`.
- **En Render deben existir:** `CLOUDFLARE_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `RESEND_API_KEY`, `APP_URL` (logo de Nebu); opcional `DOMAIN_MAX_PRICE_USD` (por defecto 15). Migración `20240113000000_forge_domain_grants.sql` ya aplicada en la DB principal.
- **PRÓXIMA SESIÓN:** ver sección 0 (plan hasta el 31; el sábado 31 arranca el CRM).

- **CIERRE DE LOS CHECKS DE A-D (2026-10-23).** Qué se midió y qué quedó. Evidencia: consola de Wyrd/Render de Samuel, `scripts/infraProbe.mjs` en Render, zips `pilates` y `galer-a`.
  **Hallazgo raíz (no era de A-D, pero lo tapaba todo):** el candado de infraestructura rechazaba pedidos reales porque el clasificador juntaba frases de lugares
  distintos con una «y» (motivo `not-in-request` en los 14 rechazos). Con el prompt de Pilates: 3/10 sin nada permitido (= «no la pediste», sin base ni cuentas), 4/10 en modo
  solo-admin equivocado, 3/10 bien. **Arreglo (`9190cb0`, `d12a5d3`):** citas por FRAGMENTOS (`infra[].fragments`), cada uno validado sin IA (literal, 2+ palabras, sin
  «no/sin/ni» cerca), señal por FRASE (`DATA_SIGNALS`, `AUTH_SIGNALS`, `CLIENT_SIGNALS` en `src/utils/infraLock.js`), la modalidad «clientes» sólo con su propia señal,
  reintento del clasificador si todo se rechaza, pregunta honesta (`infraAsk`) y marca `[INFRA_CITE:accepted|rejected|asked:motivo]` en `forge_intent_log`. Medido en Render
  (10 corridas): Pilates 10/10 `clientes`, variante explícita 10/10 `clientes`, fotografía 10/10 `admin`, control y paneles solares 10/10 nada, «no necesito cuentas» 10/10 `admin`.
  **A (fotografía) ✓:** `INFRA_CITE:accepted`, módulo `accounts`, `"mode": "admin"`, tabla con `estado default 'nuevo'`, Aplicar sin error, `site.json` con `formularios`
  (`lead`, `contact_messages`, `email`, `name`), Render: `registro público apagado (confirmado)` (el límite (1) de arriba queda VERIFICADO contra Supabase real).
  **B (Pilates) ✓ con límites:** ficha por correo y `user_id` ✓ (migración con índice parcial y `registrar_reserva` con rama `auth.uid()`), dos reservas del mismo correo = UNA
  ficha ✓, crear la cuenta de Ana enlazó la ficha y su panel muestra las 2 reservas ✓. El texto del panel vacío SÍ lo puso la IA («Tus reservas anteriores aparecerán cuando el
  negocio vincule tu cuenta»). **Sin medir en vivo:** «Vincular» (sólo PGlite), Eva. **Decisión de Samuel:** el flujo de Eva/«Vincular» se va a QUITAR con el trabajo de correo (era
  para algo que no va a pasar). **C (subir de admin a clientes) y D (proyecto viejo): NO se probaron** (Samuel: D no importa; C queda por medir la próxima vez que se toque).
  **Hallazgos abiertos (fuera de A-D):** (1) **El 404 del hosting en rutas directas (`/login`, `/admin`) SIGUE:** `scripts/vercelInspect.mjs` en el despliegue
  `nebu-13ba8525…` (creado 18:10Z) dice `vercel.json en el despliegue: NO` (el listado de archivos de la API sólo mostró `src`: puede ser incompleto) y `projectSettings.framework = "vite"`
  aunque `server.js` manda `framework: null`. `withSpaFallback` (`2584436`) está en el código; falta saber si Render ya tenía ese commit al publicar (`/api/health` da el commit)
  o si Vercel ignora el `vercel.json`. Con un despliegue NUEVO (18:21Z, Render en `00a0e26`) el 404 siguió: `vercel.json` solo no basta en ese proyecto de Vercel (causa sin aclarar). **Plan B HECHO, SIN VERIFICAR EN VIVO (`1ba6811`, Samuel decidió no hacer el check):** `public/404.html` que reenvía a `/?__spa=ruta` y `index.html` que la restaura (`server/spaFallback.js`; el log de Render dice `[deploy] rutas directas: …`). Si alguna vez /login directo sigue en 404 con ese commit desplegado, reabrir. (2) **Solo-admin no construye dónde leer los
  mensajes** (no existe `/admin`, y por eso tampoco el «Acceso» del pie): decisión de Samuel = B (avisarlo en el chat) ahora y la solución de fondo con el bloque de correo.
  (3) La lista de opciones vacía (`clases` sin filas) se trata como error y deshabilita el formulario de reserva, y la IA no siembra filas: el sitio nuevo no deja reservar
  hasta que alguien crea una clase (y el panel necesita login). Mejorar la receta: lista vacía ≠ error, mensaje claro. (4) `site.json` → `formularios[].campoCorreo/campoNombre`
  quedan `null` para los formularios de TIPO función (`reserva`): rellenarlos desde `p_email`/`p_nombre` al hacer el correo. (5) El marco del panel (`PanelLayout`), el login único
  por rol y el «Acceso» del pie (`2584436`) no se han podido ver en vivo todavía (el 404 del hosting y la falta de `/admin` lo impidieron).

- **DISEÑO «Formularios, cuentas y preparación para correos» — A, B, C y D HECHOS EN CÓDIGO (2026-10-22), ESPERA UN SOLO CHECK.**
  Por tiempo, Samuel pidió los 4 bloques de golpe (sin check por bloque); cada bloque quedó con sus pruebas automáticas.
  Peras y manzanas: (A) un formulario de contacto guarda "leads" que sólo el dueño ve, nacen como «nuevo» y el sitio ya no pide
  de vuelta la fila que guardó (eso hacía fallar el envío); (B) la ficha de la clienta se identifica por correo: dos reservas
  sin cuenta = una ficha, con sesión se usa SU ficha, y al crearle la cuenta se enlaza la ficha vieja en vez de duplicarla;
  (C) si el pedido sólo trae "guardar datos", se instala el módulo de cuentas en modalidad SOLO-ADMIN (registro público
  apagado, sin panel de cliente); con cuentas explícitas, «clientes»; (D) «Vincular» en Roles para juntar dos fichas del mismo
  correo, y el registro de formularios en `site.json` (aún no se envía ningún correo).
  Pruebas: `npm test` = 1425 servidor + 307 interfaz; `npx tsc -b --force` limpio. SQL probado con PGlite (Postgres real):
  `pgFichas`, `pgLinkFichas`, `pgGuards`. **Qué se tocó:** `registry.ts` (recetas form-safe/form-function/client-owned-rows),
  `publicFormGuard.js` (+`insert-read-back`) y `Verifier.ts` (lo repara con IA), `publicFunctionGuard.js` (una función que SÓLO
  inserta y lee `auth.uid()` ahora SÍ se juzga), `projectRoles.js` (ficha por correo, enlaza al crear), `linkFichas.js` +
  rutas `/roles/link[/preview]` + `RolesPanel.tsx`, `infraLock.js`/`moduleMaterialize.js` (modalidad en el manifiesto),
  `authSignup.js` + `server.js` (al publicar), `formRegistry.js` (+ `withFormRegistry` en `AIOrchestrator`).
  **Mundos pre-registrados (proyectos NUEVOS, después del deploy; comparar `index-*.js`):**
  A) «Landing con formulario de contacto que guarde los mensajes» (sin pedir cuentas): consola `[Módulos] instalados (sin IA): accounts`;
     `src/modules/manifest.json` con `"mode": "admin"`; la migración crea la tabla con `estado … default 'nuevo'` y política de
     insert fijando `estado = 'nuevo'`; el formulario NO trae `.select()`/`.single()` tras el insert; Aplicar sin error ni frase de
     borrado; al Publicar, `[deploy] Supabase Auth: registro público apagado (confirmado)`. **Si dice «NO confirmado»: Supabase no
     aceptó `disable_signup` por la Management API → NO es fallo del código, es el plan alterno de Samuel (registro abierto +
     Seguridad lo avisa informativo); STOP y decidir.** `site.json` trae `formularios: [{ tipo: 'lead', … }]`.
  B) Pilates Brisa otra vez (reservas + clientas + panel admin + panel cliente): modalidad `clientes`; dos reservas con el mismo
     correo (mayúsculas/espacios distintos) = UNA ficha en `clientes`; crear la cuenta de esa clienta en Roles → `clientes.user_id`
     se llena en la ficha que YA existía (no aparece una segunda) y su panel muestra sus reservas; una clienta que se registra sola
     ve el panel vacío con «Tus reservas anteriores aparecerán cuando el negocio vincule tu cuenta.» (texto que debe poner la IA:
     regla nueva en la receta, SIN verificar que la IA la siga); en Roles aparece «Cuentas con reservas anteriores» y «Vincular»
     muestra qué se junta antes de pedir confirmar.
  C) Proyecto en modalidad admin al que luego se le pide «que las clientas tengan su cuenta»: el manifiesto pasa a `"mode": "clientes"`
     y el siguiente Publicar dice `registro público permitido`.
  D) Proyecto viejo (Crumb and Hearth `ecd7929b`): un cambio pequeño NO agrega `mode` ni toca el registro público (sin línea
     `Supabase Auth: registro público` en la consola).
  **STOP ante:** un módulo de cuentas instalado sin que nadie pidiera datos ni cuentas; una página pública con `.select()` tras insert
  que NO se repare; «Vincular» que pierda reservas (comparar conteos antes/después); la clienta de otra ficha viendo reservas ajenas;
  cualquier mensaje o log con el token de gestión.
  **Límites declarados (no son fallos del check):** (1) `disable_signup` por la Management API está SIN verificar contra Supabase real
  (por eso la lectura de vuelta). (2) Proyectos con `unique(email)` de la receta vieja NO cambian solos (migración aparte, como decía
  el diseño); sus fichas igual se detectan por correo en Roles. (3) La modalidad admin depende de que el clasificador CITE «guardar
  datos» (`infraClaims`); el cableado completo del orquestador sólo lo prueba el check. (4) «Vincular» deja el registro en la consola
  del servidor (`[roles] … vincular {…}`), no en una tabla. (5) La lista de pares vinculables lee hasta 500 fichas sin cuenta por tabla.
  (6) Condiciones de seguridad del token de gestión: (a) cubierta por una prueba que busca el token en `console.*`/`res.*` de
  `server.js`; (b) la ruta de publicar y las de Roles piden dueño ANTES; (c) rotación escrita en `server/authSignup.js`. El PATCH
  de `authSignup.js` es de UN campo; `authSiteUrl.js` sigue con su lectura-modificación-escritura de `uri_allow_list` (carrera
  posible entre los dos escritores, no tocada). **Siguen pendientes (fuera de A-D):** login único por rol, cerrar sesión y navegación
  del kit del panel de admin (notas de Samuel de arriba).

- **Bloque B CERRADO (2026-10-21, `dc43293`) — ✓ 3.er check de Samuel:** enlace "Acceso" abajo y el panel funcionó.
  Lo que queda de B es la lista de "pendientes de B" de la sección 4 (no bloquea). El texto largo de abajo es
  historia de los dos primeros checks.
- **CIERRE DE B — hecho en código (2026-10-21, commits `71b5026`…`667bee7`), ESPERA UN SOLO CHECK de Samuel.**
  Para atribuir cualquier fallo, el check va ordenado por entrega. Proyecto NUEVO con el prompt de Pilates Brisa (reservas +
  clientas + panel de admin + panel de cliente); traer el SQL (archivo, ANTES de Aplicar) y la consola filtrada; comparar el
  `index-*.js` (si no es nuevo, el mundo es "no medible"). **STOP** ante: una página de admin/cliente marcada pública, un
  sitio válido bloqueado, una función legítima marcada grave, una política atada al usuario marcada abierta, un enlace roto
  tras renombrar una ruta, o cualquier cosa grave que llegue a la base.
  · **Entrega 1 — formularios públicos (revisor, sin IA):** `ReservaForm` sale "debe ser función" (cliente_id obligatorio
    hacia `clientes`); el respaldo de `@/data/clases` se quita (error visible y no deja enviar); `estado` que la base fija
    (enum/check con default constante) se quita del formulario y la política lo fija; `estado: 'Puebla'` (o cualquier
    estado de México; una lista de 3+ entidades NO es estatus) es dato del visitante y no se toca; `.from(variable)` que
    escribe = "no verificable" con el archivo.
  · **Entrega 2 — función segura:** el formulario de reservas guarda por `crear_reserva` (security definer, search_path
    fijo, sólo insert, valida, devuelve el id) con `clientes.email` único; las tablas quedan sin política para anon; el
    chat no ofrece botón. Seguridad: **cero hallazgos** sobre `has_role` y las funciones del módulo. Si la IA escribe una
    función grave: se repara sola una vez y, si no sirve, el chat dice "Quité la función …" (consola `[FUNC_GUARD:…]`).
  · **Entrega 3 — panel de cliente:** **una clienta con sesión sólo ve sus propias reservas** (otra clienta no ve las suyas);
    una política abierta de una tabla del panel de cliente se quita y se repone con filas propias; `auth.uid()` contra la
    columna equivocada = grave; `.from(variable)` en los paneles = aviso; el comentario de la política dice "panel de
    cliente".
  · **Entrega 4, parte B:** sitio en español sin `/about` ni `/services` (rutas en español, enlaces sin romper, sólo en la
    primera construcción); "Acceso"/"Mi cuenta" (es) y "Sign in"/"My account" (en); enlace de cliente aunque el encabezado
    no tenga menú ni `<nav>`; edición rápida con un enlace roto → se repara con IA (un intento); con el SQL de cuentas
    propuesto y no aplicado (falló, se descartó) aparece la pregunta "La migración de cuentas no se aplicó. ¿La intento
    otra vez?" y el "sí" escrito la vuelve a proponer sin IA.
  · **Entrega 4, parte A (roles genéricos, fase 1):** el módulo de cuentas pasa a **2.0.0**: migración
    `20000101000001_wyrd_accounts_roles.sql` (tabla `roles`, `user_roles.role` texto con llave, `has_role(uuid, text)`);
    probada contra Postgres real (PGlite, carpeta temporal) en proyecto NUEVO y en uno que venía del enum. En el check:
    Aplicar corre las dos migraciones del módulo sin error ni frase de borrado; Ajustes → Base de datos → Roles lista
    "Administrador" y "Cliente" y, sin administradores, dice "Nadie es administrador todavía. Crea tu usuario administrador
    aquí."; sin cuentas, "Este sitio todavía no tiene cuentas de usuario."; pedir "crea un rol llamado recepción" contesta
    "Por ahora tu sitio maneja administrador y clientes…" sin gastar créditos. **Un proyecto VIEJO con el módulo 1.0** (Pilates
    Brisa de hoy) recibe la 2.0.0 en su siguiente edición como migración pendiente: aplicarla conserva sus usuarios y roles.
  **Tras el primer intento del check (2026-10-21) — mundo inesperado y su arreglo:** la IA escribió la política
  `cliente reads own reservas` ANTES de crear `cliente_de`; Postgres: «function public.cliente_de(uuid) does not exist»
  (las dos migraciones del módulo 2.0.0 SÍ se aplicaron en la base real). Arreglo en tres piezas, probadas en Postgres real con
  ESA migración (`server/fixtures/pilatesBrisaAiMigration.sql`): (1) **reordenar dependencias sin IA** (`migrationOrder.js`:
  sólo se mueve lo imprescindible; lo ambiguo, los `do $$` y los ciclos no se tocan; los ciclos van a reparación con IA);
  (2) `cliente_de(auth.uid())` cuenta como filas propias sólo si su cuerpo es EXACTAMENTE el mapeo (se acabó el aviso falso);
  (3) **Wyrd escribe las políticas de filas propias del panel de cliente** (`wyrd_cliente_<tabla>_leer_propias` en
  `<sello>_wyrd_roles_cliente.sql`); las de la IA sobre esas tablas se descartan; la receta ya no le pide `cliente_de`.
  **En el check, de nuevo con proyecto NUEVO:** consola `[Migraciones] orden de dependencias corregido sin IA` (si la IA
  vuelve a ponerlo al revés), `[Roles] políticas de filas propias de la IA descartadas` y `[Roles] panel de cliente: políticas …
  generadas por Wyrd`; Aplicar corre TODAS las migraciones sin error (incluida `…_wyrd_roles_cliente.sql`); la clienta con sesión
  ve sólo sus reservas.
  **2.º intento del check (2026-10-21, proyecto NUEVO) — dos hallazgos:** (1) el archivo de Wyrd salió con sello `20240601000001`
  y la migración de la IA se renombró a `20261021082757` → el de Wyrd quedaba ANTES de sus tablas (las migraciones `_wyrd_` no se
  renombran). Arreglado: su sello va 10 min después de ahora y de todo lo existente (prueba con `resolveMigrationTargets` y
  Postgres real). (2) la primera migración (`wyrd_accounts.sql`) dijo `no_schema_change` en una base nueva y el verificador frenó
  el lote (la IA nunca se aplicó → `crear_reserva` no existía → PGRST202). La base SÍ tenía las dos `has_role` (v1 y v2 aplicadas),
  pero el runner dijo no haber tocado la v2: **causa NO determinada** (hipótesis: una ejecución doble). Mitigación hecha: un archivo
  `_wyrd_*` idempotente que no cambia el esquema ya NO frena el lote (`continuesBatch`; el SQL de la IA sigue fail-closed) y el runner
  deja en consola `[MigrationRunner] sin cambio en …: columnas antes/después y tablas antes`. **Si vuelve, mirar ESA línea.**
  **4.º intento del check (2026-10-22, proyecto NUEVO) — todo se aplicó, y dos hallazgos:** (1) **cada migración corrió DOS veces**
  (log: «sin cambio en …wyrd_accounts.sql: columnas antes=3», y la de la IA, la 2.ª vez: «relation "clientes" already exists»): al
  pulsar «Confirmar», el botón sólo se bloqueaba al pasar a `applying`, DESPUÉS de leer los archivos del servidor; un segundo clic /
  Enter en esa ventana lanzaba un 2.º lote, y el aviso de fallo de la 2.ª pasada BORRÓ del proyecto el archivo de una migración que
  sí estaba aplicada. Explica también el «sin cambio» y el `has_role` ×2 de los intentos anteriores. Arreglo: candado sincrónico
  por proyecto (`tryAcquireApply`/`releaseApply`). **Ojo con ese proyecto:** su migración de la IA ya no está en los archivos
  (recuperable del historial de versiones) aunque la base la tiene. (2) la receta `nebu-public-form-function` NO llegó al paso de la
  migración (log: «patrones para …create_pilates_brisa.sql → roles-has-role, public-form-safe, client-owned-rows»): no cabía bajo
  7000 y se saltaba en silencio. Arreglo: los pasos de migración tienen su propio tope (`MAX_PATTERN_CHARS_FOR_MIGRATIONS` = 12000;
  cuesta unos ~1.2k tokens más sólo en ese paso); el resto sigue en 7000.
  **Otros datos del log (sin tocar):** 38 hallazgos visuales (contraste 2.66:1 en el menú/pie/«Saber más», 3 textos encimados en
  celular) y la reparación visual «no mejoró (3 → 3)»; total 626 s (implementar 391 s, guardar 154 s); `/reservar` sin equivalencia
  en la tabla de idiomas (agregada `reservar↔book`).
  **5.º intento (proyecto NUEVO con los arreglos, 2026-10-22):** el formulario reserva y el panel de admin lo muestra (OK). Dos
  reservas con el mismo correo + una de otro: correcto (1.ª comprobación). **2.ª comprobación SIN resolver:** las reservas se
  confirmaron en admin y la cuenta de cliente AÚN no las ve en su panel. Causa más probable (SIN verificar): `clientes.user_id`
  queda NULL porque la cuenta se creó sin ligar la ficha (la receta `admin-users` sólo liga si recibe `cliente_id`). Falta evidencia:
  `select id, email, user_id from clientes` + `select user_id, role from user_roles` en el Supabase del proyecto, y cómo se creó la cuenta.
  **Notas de Samuel para el kit/diseño (pendientes, sin tocar):**
  - Un solo login: `/login` para todos los roles y que, al entrar, mande a su panel según el rol (admin → `/admin`, cliente → `/cliente`);
    `/cliente` y `/admin` son PANELES protegidos, no páginas de login. Por verificar que hoy redirige por rol.
  - Kit del panel de admin: botón de **cerrar sesión**.
  - Kit del panel de admin: **navegación** propia (hoy sólo se navega con la barra del navegador).
  **Diagnóstico del 5.º intento (2026-10-22):** CONFIRMADO. `clientes` = 3 fichas, las 3 con `user_id` null; `user_roles` = admin + 2 cliente.
  La pestaña Roles (`server/projectRoles.js`, `fichaTablesFrom`) sólo trata como ficha las tablas con `user_id` ÚNICO (la receta no lo
  exige) y NUNCA busca la ficha que el formulario ya creó por correo → cuenta sin ficha enlazada → panel vacío. Corrección puntual del
  proyecto: UPDATE por id de las 2 fichas (Samuel: «Sí se ven las reservas»).
  **DISEÑO ACORDADO «Formularios, cuentas y preparación para correos» (pendiente; bloques A→B→C→D, un check por bloque):**
  - Tipos: a) lead (insert directo a una tabla, anon sólo insert, `estado` default 'nuevo' fijado en el with check, sin `.select()/.single()`
    en inserts públicos —lint—, lista en el panel de admin); b) reserva sin cuenta (función actual; datos del negocio sin listas fijas, sólo
    estatus); c) reserva con cuenta (misma función + panel de cliente).
  - c mínima: Roles enlaza por correo normalizado una ficha sin cuenta, o la crea; la clienta que se registra sola NO se enlaza (panel vacío con
    texto «Tus reservas anteriores aparecerán cuando el negocio vincule tu cuenta.»); reserva con sesión usa la ficha de su `user_id` y la crea
    si falta, NUNCA se pega a una ficha sin cuenta por coincidir el correo; políticas `wyrd_cliente_<tabla>_leer_propias` las genera Wyrd.
  - Esquema de ficha: `unique(user_id)` + índice parcial `unique(lower(trim(email))) where user_id is null`; la receta y la función de reserva
    deben usar `on conflict (lower(trim(email))) where user_id is null do nothing` EXACTO (si no coincide Postgres no encuentra el índice y la
    reserva falla); la prueba PGlite usa la función REAL de la receta, no una copia. La ficha la identifica la especificación del rol cliente.
    Proyectos ya creados con `unique(email)` NO cambian solos (migración aparte).
  - «Vincular» (panel de admin, transacción): aparece con cuenta y ficha sin cuenta del mismo correo; ficha de la cuenta vacía → se borra y la
    anterior recibe el `user_id`; si ambas tienen datos → mueve todas las llaves a `clientes.id` (leídas del esquema) y borra la sobrante. ANTES
    el dueño ve qué se junta («La ficha de Ana sin cuenta tiene 3 reservas y 1 pago…») y confirma; queda REGISTRO de qué se movió/borró. Si una
    llave única choca → se cancela todo y dice «No pude vincular automáticamente porque las dos fichas tienen datos que no se pueden juntar.»
  - Módulo de cuentas: modalidades solo-admin (registro público desactivado) / con clientes (registro permitido, sin enlace automático hasta que
    haya verificación de correo). Candado: la señal «guardar datos» (a o b) autoriza el módulo en modalidad SOLO-ADMIN y nada más; con clientes
    exige señal explícita. Paso de solo-admin a con clientes: la actualización del módulo REACTIVA el registro y queda en el manifiesto.
  - Registro de formularios en `site.json` (`formularios: [{id, tipo, tabla|funcion, campoCorreo, campoNombre}]`); hoy no se envía ningún correo.
    Contrato futuro (correos): acuse + aviso con Resend; verificación única; enlace automático al confirmar correo (trigger con huella oficial,
    sólo si el proyecto exige confirmación; email_confirmed_at vacío→lleno o cuenta creada ya confirmada; nunca en cambio de correo);
    límite de envío por formulario/IP.
  - Pruebas PGlite: lead entra sin cuenta, visitante no lee, estado 'nuevo' aunque mande otro; lint de `.select()`; Ana sin cuenta → Roles →
    ve sus reservas; Ana se registra sola → vacío → «Vincular» → ve todo; atacante con el correo de Ana no ve nada; dos reservas con mismo
    correo (mayúsculas/espacios) → una ficha; vincular con reservas y pagos hacia cuenta con reserva → todo en una ficha; llave única que choca →
    transacción cancelada, nada se pierde.
  **Investigación C (Auth), 2026-10-22:** Wyrd YA llama a `GET/PATCH https://api.supabase.com/v1/projects/<ref>/config/auth` con
  `SUPABASE_MANAGEMENT_TOKEN` (token de la cuenta de Wyrd, no la llave del proyecto) en `server/authSiteUrl.js` (`configureAuthSiteUrl`,
  disparado al publicar, `server.js` ~1638). Es el mismo endpoint de Auth → C es viable tal cual. SIN verificar todavía: que el PATCH acepte
  `disable_signup` en estos proyectos (probar en un proyecto de prueba con lectura posterior); si no, plan alterno de Samuel: registro abierto
  también en solo-admin, Roles separa «cuentas sin rol», Seguridad lo muestra como aviso INFORMATIVO. El mismo GET da la confirmación de correo
  (para decidir el enlace automático futuro).
  **Condiciones de seguridad para tocar la config de Auth (Samuel, 2026-10-22; SIN verificar, revisar al abrir el bloque C):**
  1. `SUPABASE_MANAGEMENT_TOKEN` es la credencial más poderosa de Wyrd (controla TODOS los proyectos de TODOS los usuarios). Confirmar:
     (a) sólo vive en el servidor y nunca sale en logs, respuestas ni mensajes de error; (b) cada llamada verifica ANTES que el usuario es
     dueño del proyecto que se toca (como la pestaña Roles); (c) plan de rotación escrito: dónde se cambia y qué se rompe al cambiarlo.
  2. Al escribir la config de Auth: PATCH de UN solo campo (registro público o confirmación de correo), nunca la config completa a partir de una
     copia leída antes (pisaría lo que cambió `authSiteUrl.js`). Dato ya visto: `configureAuthSiteUrl` ya manda un cuerpo parcial
     (`site_url` + `uri_allow_list`), pero su `uri_allow_list` se lee-modifica-escribe (carrera posible entre dos escritores).
  **Desviación declarada (decidir):** el diseño decía `escribir_propias` en el rol cliente cuando la página escribe; NO se
  deriva, porque choca con la regla vigente (una clienta nunca recibe UPDATE/DELETE: RLS no limita columnas y podría cambiarse
  el `estado` o el precio de su fila; sus acciones son funciones). Las escrituras de las páginas de cliente se REPORTAN
  (`orch.clientRoleWrites`). Si se quiere `escribir_propias`, hay que decidir qué columnas puede tocar.
  **Límite:** el reordenamiento sólo usa las migraciones de ESTE pedido como secuencia (las propuestas antes y aún sin aplicar no
  se reescriben).
  **Pruebas con Postgres real (2026-10-21):** `@electric-sql/pglite` (0.2.17, dependencia de desarrollo) corre en `npm test`
  (`server/pg*.test.js`, ayuda en `server/pgHarness.js`): el SQL de TODOS los módulos del catálogo (la tienda entra sola),
  cada nivel de permiso con quién ve/escribe qué filas, y los casos de los guards (with check fijado, función pública con
  `on conflict do nothing`, el ataque a `user_roles` con y sin guard, tabla del panel cerrada). Encontró tres errores del
  SQL/recetas que las pruebas de texto no veían.
  **Quitar un permiso (decidido):** `drop policy` de una política `wyrd_<rol>_<tabla>_<nivel>` dentro de una migración
  `*_wyrd_roles_*` NO pide la frase de borrado (`isWyrdPolicyDrop`); cualquier otra cosa, sí.
  **Límites declarados (no son fallos del check):** el cableado completo del orquestador sólo lo prueba el check (las piezas
  tienen pruebas); la validación de funciones es aproximada; el guard acepta una política con `auth.uid()` contra una columna
  llamada `user_id` sin llave (con nota de calidad de datos); "antes de la primera publicación" se aproxima con "primera
  construcción"; no existe tope global de reparaciones por generación (cada reparación es de un solo intento y se cobra como
  cualquier llamada); `form-safe` tiene 32 caracteres de margen bajo el tope de 7000 por paso (cualquier texto nuevo en
  `form-safe`, `roles-has-role` o `client-owned-rows` rompe `patternRouting.test.js`).
- **Ensayar las migraciones en una copia antes de proponerlas (idea de Samuel, 2026-10-21; bloque aparte; decidido 2026-10-25: NO antes del 31):** con PGlite ya
  en el proyecto, la protección más fuerte es correr las migraciones pendientes en una copia del esquema actual de la base del
  proyecto: si fallan ahí, se reparan ANTES de que el usuario vea el error. Requiere reproducir el esquema actual en la copia
  (leer la base real: tablas, columnas, tipos, funciones, políticas) — por eso es un bloque. Cubriría el fallo de Pilates
  Brisa y cualquier otro que el reordenamiento no vea (tipos, extensiones, nombres duplicados).
- **Roles genéricos, FASE 2 (ENTRA antes de noviembre, bloque 5 de la sección 0; ya diseñado por Samuel — parte A4):** la IA propone la especificación de un
  rol nuevo (`{rol, nombre, areas, tablas: {…}}`, vocabulario y plantillas ya en `src/utils/roleSpec.js`); Wyrd la valida sin
  IA (candado de cuentas, nada sobre roles/user_roles/auth, cadena hacia auth.users en cada permiso `_propias`, y se PREGUNTA
  si falta); UNA pregunta de confirmación en palabras simples; Wyrd genera `<sello>_wyrd_roles_*.sql` (registro del rol +
  políticas, `alter policy` si existe y `create policy` si no) y las rutas del área con `RequireRole` por el ensamblador;
  quitar un rol con usuarios asignados no se hace en silencio. **Decidido (Samuel, 2026-10-21) — antes de la fase 2:** los roles
  que no son admin NUNCA escriben por política, sólo por funciones (RLS no limita columnas: un instructor con `escribir_propias`
  sobre sus clases podría cambiar el precio). El vocabulario de escritura de `roleSpec.js` (`escribir_propias`,
  `escribir_todas`, `borrar_*`) se sustituye por **acciones** que Wyrd genera desde plantillas de funciones `security definer`
  (p. ej. `cambiar_estado` limitado a ciertos valores, `editar_campos` con una lista fija de columnas). Es consistente con el
  panel de cliente. Hoy `policiesFor` todavía genera los niveles de escritura (sólo se usan en pruebas, ningún flujo los
  emite): cambiarlo es lo PRIMERO de la fase 2. **Punto abierto:** quitar un permiso necesita `drop policy`,
  que pide la frase de borrado — decidir si se exenta `wyrd_*` o se pide la frase.
- **Tablas del panel de admin sólo-admin (2026-10-21, `5f8cd5a`) — ✓ checado en Pilates Brisa:** Aplicar sin error ni
  frase de borrado, Seguridad → Revisar sin amenazas, `/admin` por "Acceso" con Clientas y Reservas. El guard no tuvo
  nada que corregir (la IA ya escribió políticas sólo-admin); su comportamiento vivo sigue respaldado sólo por sus 10
  pruebas (`server/adminTableGuard.test.js`). Límite sin probar: `.from(variable)` no se detecta. Detalle:
  (`rlsPolicyGuard.js`: `evaluateAdminTables`,
  `fixAdminTables`, `adminTableWarnings`; cableado tras los otros guards en `AIOrchestrator`). Una tabla que lee SÓLO
  `src/(pages|components)/admin` pierde sus políticas abiertas (SELECT de cualquiera; INSERT de `authenticated`) y gana
  `wyrd_admin_<tabla>` (for all, `has_role(…,'admin')`), sin DROP. Sólo si el módulo de cuentas está instalado; si no,
  aviso. INSERT de anon no se toca (formulario). Tabla compartida con otra página: aviso, no grave, sin cambios.
  Ya cubierto antes: UPDATE/DELETE/ALL de cualquier rol (`client-write-policy`) y lectura abierta con datos personales
  (`stripPiiPublicRead`). **`create_clients`:** NO se reprodujo en Pilates Brisa (tablas `clase_types`, `clientes`,
  `reservas`, sin repetidas); la causa sigue sin verificar. Si vuelve, guardar el SQL antes de Aplicar y decidir entre
  duplicados en el lote, comparar contra la base real (lectura de esquema ya existe en `/api/db/:id/schema`;
  reescribir `create table` como `alter … add column if not exists`, tipos distintos = grave, nunca borrar) y esquema
  declarativo (bloque propio; necesita parser/base de prueba que hoy no hay).
- **Mensaje final: viñetas y tarjeta con scroll (pedido de Samuel 2026-10-21, bloque aparte, ya con evidencia):** en
  Pilates Brisa el mensaje salió en UNA línea con los avisos separados por " - " (el cambio de `7f8e060` no se ve:
  falta saber si el texto llega sin saltos de línea o si la tarjeta los junta al pintarlos; NO se leyó aún el
  código, empezar por `src/pages/StudioEngine.tsx` ~l.974 y el componente que pinta el mensaje). Lo pedido: línea
  "Proyecto generado: …" arriba; luego UN párrafo por aviso, cada uno con viñeta y separado por línea en blanco; la
  tarjeta con alto máximo igual al de "Mostrar SQL" y scroll por dentro (no crece); barra de desplazamiento BLANCA
  (contraste). Mundos: 4 avisos → 4 viñetas sin que la tarjeta crezca más que la vista de SQL; un aviso → sin barra ni
  hueco; STOP si la barra no se ve o el texto queda cortado sin poder llegar al final. Además "Los productos y la
  historia son de ejemplo" salió en un sitio sin productos (revisar cuándo aplica ese aviso).
- **Presentación — "Puliendo…" ✓ (éxito en Pilates Brisa, 2026-10-21);** la tarjeta de BD sin ceros y Roles sin
  Nombre/Teléfono sin ficha salieron ✓. Sigue sin checar sólo el mensaje en viñetas (arriba).
- **`create_clients` ya existe (nota, sin resolver):** el proyecto se borró y no se pudo ver el SQL. Si vuelve: ANTES
  de pulsar "Aplicar", abrir "Mostrar SQL" y guardar el texto (o copiarlo del historial de versiones antes de que se
  quite). Con eso se decide si falta una revisión previa de "create table" repetido / sin `if not exists`.

- **Bloque B, resultado del 2.º check (2026-10-20, `4bb47ee`):** ✓ A (rutas `/ /contacto /nosotros`, sin enlaces
  borrados) · ✓ B: módulo instalado, las dos migraciones se aplicaron en orden sin error, `[Módulos] SQL aplicado`,
  Roles en estado listo (admin y cliente), usuario creado, publicar funcionó. **MUNDO INESPERADO (STOP), diagnosticado
  con el zip del proyecto (`nebu-referencias/fisio.zip`, extraído en `_extraidos/fisio-movimiento-norte`):** el panel
  SÍ está montado bajo guardia (`/admin` dentro de `<RequireRole allow={['admin']}>`, páginas en `src/pages/admin/`);
  mis hipótesis anteriores (páginas sueltas / recetas sin App.tsx) eran FALSAS. Las causas reales: (1) NINGÚN enlace
  lleva al panel ni a /login (Header: 3 enlaces, Footer: 3) → el dueño no sabe cómo entrar; (2) las páginas del panel
  navegan a rutas que la IA inventó (`/admin/clientes`, `/admin/clientes/nuevo`, `/admin/clientes/editar/:id`) y Wyrd
  montó `/admin`, `/admin/client-list`, `/admin/client-form` (por el nombre del archivo; el campo `route` del plan
  sólo cubre páginas públicas y no hay ruta con `:id`) → todos los enlaces internos del panel caen en 404 y editar
  un cliente no existe. Es el mismo fallo 1 del primer check, ahora en las páginas del panel. Además cada página
  del panel trae su propio `navigate('/login')` por si no hay sesión (redundante con el guardia; inofensivo).
  **Arreglo (3.er check, ESPERA CHECK):** (a) el plan declara `route`/`routes` + `access` (public|admin|cliente)
  en cada página, incluidas las del panel con `:id`; se guarda en `manifest.routes`; Wyrd monta rutas absolutas bajo
  `RequireRole` (+ `AdminLayout`/`ClienteLayout` sin path si existen) y `/admin` redirige a la ruta más corta si
  nadie la declaró; (b) los pasos del Implementer reciben un bloque `SITE ROUTES` con todas las rutas; (c)
  `src/utils/linkAudit.js` revisa TODOS los `to=`/`href=`/`navigate()` (también plantillas `${id}`) con lógica de
  `matchPath`; corrige sin IA sólo lo inequívoco (misma ruta con otra grafía, única ruta hermana bajo el mismo
  prefijo, nunca un enlace con `${…}`); si 2+ archivos apuntan a la misma ruta inexistente y UNA sola ruta sin
  enlaces tiene su forma, corrige la TABLA; lo demás va a `Verifier.repairLinks` (IA, un archivo a la vez, con la
  lista de rutas); lo armado en ejecución se salta (queda para la revisión visual D2); (d) enlace de acceso sin IA:
  sólo admin → "Acceso" en el pie (`/admin`); con panel de cliente → "Mi cuenta" en el menú (`/cliente`); no se
  agrega si el menú/pie ya enlazan a `/login` o al panel. Repetido sobre el proyecto real (fisio.zip): el revisor
  detecta los 8 enlaces rotos del panel (no los corrige solo: hay 2 candidatas), con rutas declaradas quedan 0, y el
  enlace de acceso cae en el pie. **Mundos (proyecto NUEVO, mismo prompt de B):** consola con `[App] armado sin IA`
  mostrando rutas `/admin/clientes`, `/admin/clientes/nuevo`, `/admin/clientes/editar/:id`; sin `[links]` (o
  `[links] reparado N/N`); en el sitio publicado el pie trae "Acceso"; `/admin` → login en su lugar → entra y
  Clientes / Nuevo / Editar navegan sin 404; sin sesión `/admin/clientes` pide login (nunca muestra el panel).
  STOP: un clic del panel cae en 404, una página de panel pública, o un enlace conectado a la página equivocada.
  **Límites:** textos del enlace de acceso en español; el enlace de cliente sólo se agrega si hay `array` de menú o
  `<nav>`; la reparación con IA no corre en ediciones rápidas (solo en pedidos con plan).
- **Bloque B, 2.º check — arreglos del primer check (2026-10-20), ESPERA CHECK.** El 1.er check (`2d6d9fa`) encontró
  4 fallos, todos míos: (1) A: la IA llamó los archivos `NosotrosPage.tsx`/`ContactoPage.tsx` → rutas
  `/nosotros-page` y el reparador BORRÓ los enlaces `/nosotros` y `/contacto` del menú; (2) B: la migración de la IA se
  aplicó antes que la del módulo (`has_role(uuid, unknown) does not exist`); (3) B: el fallo borró también la migración
  del módulo, que ni se había intentado, y el manifiesto seguía diciendo "instalado"; (4) B: "Reparé además un error
  preexistente en…" listaba archivos que escribió Wyrd. Arreglos: la RUTA sale del plan (campo `route` en los pasos
  que crean páginas, guardado en `manifest.routes`); respaldo = nombre del archivo SIN el sufijo `Page`; enlaces del
  menú/pie: sólo se quitan los de páginas que Wyrd registró como FALLIDAS; uno que no coincide con ninguna ruta, sin
  página fallida, NUNCA se borra (se conecta si una sola ruta coincide, si no `[lint] … apunta a /x y no existe esa
  ruta` y se deja); la propuesta de migraciones se ordena por nombre (la del módulo, sello de 2000, va primera); un
  fallo al aplicar quita SÓLO la que falló y deja pendientes las que no se intentaron (cambia la decisión del
  2026-09-30); NUNCA se quita una migración `<sello>_wyrd_*.sql`; el manifiesto distingue **instalado** de
  **aplicado** (`sql: 'pending'|'applied'`; el botón Aplicar lo marca; con `pending` el candado NO cuenta las cuentas
  como existentes, el chat avisa, y si el archivo SQL falta se vuelve a poner); aviso falso quitado.
  **Mundos para repetir (proyectos NUEVOS):** A) mismo prompt: consola con rutas SIN `-page` (o las declaradas por el
  plan), el menú conserva Nosotros y Contacto, ningún `enlaces … quitados`. B) mismo prompt: la propuesta lista
  PRIMERO `20000101000000_wyrd_accounts.sql`; Aplicar corre las dos sin error; sin "Reparé además un error
  preexistente…"; consola `[Módulos] SQL aplicado`; luego Roles (listo, admin y cliente), crear admin, publicar y
  los mundos publicados del primer check (`/admin`, recargar, `?next=`, `insert` en `user_roles` rechazado).
  Si una migración de la IA falla de verdad: sólo ella sale, el módulo queda aplicado y no desaparece nada más.
  **Límite conocido:** si el SQL del módulo existe, está pendiente y su aplicación falló, hoy no hay botón para
  reintentarlo (el archivo se queda; hay que pedir la migración otra vez). Las migraciones de la IA que no se
  intentaron quedan como archivos sin propuesta.
- **Bloque B — App.tsx lo arma Wyrd + módulo de cuentas (2026-10-20, `2d6d9fa`).** Un solo PR, sólo proyectos
  NUEVOS (los que tienen `src/modules/manifest.json`; el primer build lo crea siempre). Qué hace:
  · **Módulos de infraestructura** = categoría nueva, separada de los kits (la regla "kits sin base de datos" queda
    intacta). Catálogo `src/services/modules/`, instalador `src/utils/moduleMaterialize.js`. Un módulo sólo se instala
    si el candado lo permitió (nunca por omisión), puede importar `{ supabase } from '@/lib/supabase'` y nada más, trae
    SQL idempotente y versionado, y la IA no escribe ninguno de sus archivos (se descarta, igual que theme.css).
    El primero es `accounts`; el segundo será la tienda.
  · **Hueco cerrado:** en un proyecto de Wyrd, `existingInfra` ya NO deduce "cuentas" de `user_roles`/`has_role`/
    `signInWithPassword` en el código de la IA; sale sólo del manifiesto. Proyectos viejos: igual que antes.
  · **accounts:** `AuthProvider`, `RequireAuth`, `RequireRole` (login EN SU LUGAR, espera a cargar la sesión: sin
    parpadeo), `LoginForm` (con "¿Olvidaste tu contraseña?"), `/login` (`?next=` sólo rutas internas: empieza con `/`,
    segundo carácter no `/` ni `\`, sin caracteres de control), `/reset-password`. SQL `20000101000000_wyrd_accounts.sql`
    (enum `app_role` admin/cliente, `user_roles` con sólo lectura de lo propio, `has_role(uuid, app_role)` security
    definer; SIN `DROP`: un drop le pediría al usuario la frase de borrado). No se renombra y sale primera.
  · **App.tsx** (`src/utils/appAssembler.js`): rutas desde los archivos de `src/pages` (kebab-case sin acentos), `/`
    = Index, 404 al final, `React.lazy` salvo Index, `AuthProvider`/guardias sólo si el módulo está instalado,
    paneles `src/pages/admin|cliente` bajo su guardia y fuera del Layout, NUNCA sin guardia. Enlaces del menú/pie a
    rutas inexistentes: se corrigen (grafía) o se quitan sin IA; anclas, externos y archivos nunca. Página que falla
    (o sin `export default`): sin ruta, sin enlace y pregunta en la cola del chat.
  · Recetas de cuentas/roles/recuperar contraseña cambiadas a "usa el módulo, no lo escribas" + prueba que lo vigila.
  · Pestaña Roles: texto nuevo; la asignación de roles ya era del servidor con la llave de servicio (verificado).
  **Mundos pre-registrados (proyectos NUEVOS creados después del deploy; NO usar fixtures viejos para A/B):**
  A) Sitio SIN cuentas (p. ej. panadería, 3 páginas): consola `[App] armado sin IA: N rutas (/ /nosotros …)`, sin
     `[Módulos] instalados`; `src/App.tsx` con la cabecera "lo escribe Wyrd"; `src/modules/manifest.json` con
     `modules: {}`; barra de páginas y enlaces del menú/pie llevan a páginas reales; ruta inexistente → 404.
  B) Sitio CON panel ("…con un panel de administración donde vea los clientes"): `[Módulos] instalados (sin IA):
     accounts`; mensaje final «Tu panel está listo…»; archivos `src/modules/accounts/*`; la migración
     `20000101000000_wyrd_accounts.sql` se propone PRIMERA y "Aplicar" NO pide la frase de borrado; tras aplicar,
     Ajustes → Base de datos → Roles en estado listo con admin y cliente (sin el texto viejo); crear el admin con
     contraseña ahí. Ya PUBLICADO: `/admin` sin sesión → formulario en su lugar; al entrar sigue en esa URL; recargar
     dentro → "Cargando…" y panel, sin parpadeo del login; usuario sin rol → «Tu cuenta no tiene acceso»;
     `/login?next=//ajeno.com`, `/\ajeno.com`, `https://ajeno.com` → inicio; `?next=/admin` → `/admin`; desde la
     consola del navegador, un `insert` en `user_roles` con un usuario normal → rechazado.
  C) Proyecto viejo (Crumb and Hearth `ecd7929b`): un cambio pequeño NO toca `src/App.tsx` y la consola no trae
     `[App]` ni `[Módulos]`. (`bf056358` no se toca.)
  D) Página que falla de verdad: no se puede provocar; se observa cuando ocurra (sin enlace, pregunta en el chat, un
     "sí" la genera y vuelve su enlace).
  STOP ante: panel sin guardia, `user_roles` escribible desde el navegador, `App.tsx` de proyecto viejo cambiado,
  cuentas instaladas sin que el pedido las haya pedido.
  **NO quedó hecho en este PR (decirlo, no esconderlo):** (1) la revisión de seguridad NO exige todavía "toda tabla
  de una página protegida tiene RLS con la misma regla de rol" — hoy sólo es regla de la receta y del contrato del
  módulo; (2) un rol nuevo ("empleado"): existe `roleMigration()` (migración de Wyrd validada) pero NO está enlazada
  al chat/candado; (3) rutas "en el idioma del sitio": sólo regla del planificador, sin validación en código;
  (4) las páginas de producto no las pone Wyrd todavía (bloque de página de producto); (5) el cableado del
  orquestador (`withModules`/`withAppRoutes`/pregunta de páginas) sólo está probado por tipos y por las piezas
  puras: su prueba real es este check.
- **Estilos al reabrir un proyecto (`bce1b10`) — ✓ checado 2026-10-20** (línea `[Tema] reparado al abrir: 15 alias…`,
  resto bien). Pasa a Checados.

- **DISEÑO DE CORREOS (2026-10-24, en papel; nada construido; 2026-10-25: la parte de FORMULARIO sólo se construye si un cliente lo pide explícitamente, ni aviso ni acuse por defecto).** Cuenta (confirmar, recuperar) = Supabase Auth del proyecto + SMTP de Resend, plantilla escrita al GUARDAR en Ajustes → Correo
  (variables propias `{{enlace}} {{correo}} {{sitio}}`, `{{` literal escapado). Formulario (mensaje nuevo, acuse, reserva) = cola `wyrd_correos_salida` en la base del proyecto (trigger; `pg_net` avisa a Wyrd,
  `pg_cron` del proyecto reavisa pendientes; sin barrido global; id de fila = idempotencia en Resend; columna `enviar_en`). Acuse APAGADO por defecto, sólo texto fijo, 1 por correo/día; límites por correo y por
  formulario (sin IP); campo trampa → fila «sospechosa», sin correo. Marca en campos (logo, 2–3 colores, textos) + HTML opcional; «Aprobar estilo» y dominio verificado = dos interruptores. Llave Resend por proyecto
  (plan B: sin restricción de dominio, rotable). **E0 = sólo verificar** (SMTP/plantillas de Auth por la API de gestión, llave Resend por API, `pg_net`/`pg_cron` en un Supabase real), sin tocar producto. Aviso: cualquier texto
  nuevo en las recetas de formulario (campo trampa) rompe el tope de 7000 de `patternRouting.test.js`.
  **E0 corrido (2026-10-24, proyecto de prueba ref `otqaxrglainhjxtwgrbw`, `scripts/emailProbe.mjs`):** ✓ campos de Auth presentes (también `hook_send_email_*`), SMTP aceptado, `pg_net`/`pg_cron` disponibles (sin instalar).
  **1.ª corrida:** llave de Resend sólo de envío (401 en `/domains`) y correo por Supabase con asunto por defecto. **2.ª corrida ✓ (llaves separadas: `RESEND_API_KEY` completa + `RESEND_SEND_KEY` sólo envío; script con espera de 15 s):**
  llave restringida creada y borrada; los campos «extra» son los interruptores `*_custom_contents` que Supabase prende solo al escribir un asunto/plantilla (esperado); correo por Resend con asunto y remitente `nebustudio.com`; restauración sin diferencias.
  **E0 = Camino 1 viable.** Causa de la 1.ª falla: consistente con retraso de propagación tras escribir (≤15 s, no medido) → E1: esperar antes del primer envío de prueba. **Sin medir:** el hook (Camino 2), `create extension` de `pg_net`/`pg_cron`
  (E2), y `rate_limit_email_sent` vale 2 por hora con SMTP propio → E1 debe subirlo y verificar que se deja escribir.
  **Notas de Samuel para E1:** (1) sin espera fija: al guardar dice «Se activa en unos segundos»; «Enviarme una prueba» relee Auth y espera a que asunto y SMTP coincidan (tope ~60 s) y si no, lo dice sin mandar; (2) cada
  escritura de config compara antes/después y registra campos que cambiaron sin escribirlos (salvo los dos `*_custom_contents`); (3) límite de envío por defecto razonable para correos de cuenta, ajustable por proyecto, sin pasar
  del plan gratis de Resend (no se paga por ahora); (4) `emailProbe.mjs` revisado: sin llaves ni ids, sólo el remitente `noreply@nebustudio.com`; queda como herramienta de diagnóstico.

## 2. En main, esperan check en vivo

- ✓ HECHOS (Samuel, 2026-10-25): check con base de datos, Publicar = vista previa, galería, fotos y mapa, K5 con WhatsApp real, paleta (casi todo).
- **Seguridad "Ignorar"** (I1–I4, Vertigo `087ddaf3`): aplazados por Samuel.
- **Unsplash para Victor — PENDIENTE:** crear un proyecto sólo para esto y mandarle las pruebas. Medir: log de Render `[images/downloads] … usadas N`, enlaces UTM en el pie (captura), el contador de Downloads sube.
- **Paleta:** el mapeo sin IA en vivo (cuando una generación escriba `gray-*`/`blue-*`: `[Tema] colores genéricos →
  marca` o `[lint] … sin IA`); un sitio de dirección oscura conserva sus bandas oscuras.
- **D2:** ANOTADO (Samuel 2026-10-25), seguimiento pasivo: una página que de verdad se caiga (aún no ocurrió): hallazgo con la ruta y reparación.

## 3. Checados (✓)

- 2026-10-21: tablas del panel de admin sólo-admin (`5f8cd5a`; Pilates Brisa: Aplicar, Seguridad y `/admin` ✓, pero el
  formulario público salió roto → bloque de formularios) · Bloque B (App.tsx armado por Wyrd + módulo de cuentas + rutas del panel + enlace de acceso) · tarjeta de
  BD sin "0 archivos" · Roles sin Nombre/Teléfono si no hay ficha.
- 2026-10-20: estilos que se perdían al reabrir (tema reparado al abrir, 15 alias, una vez).
- 2026-10-19: colores shadcn conectados al tema + moneda escrita + sin sugerencias de base no pedidas + aviso de
  guardar sólo con cambios + textos de variantes (C1–C6) · D2 páginas medidas (D2-1, D2-3) · avisos que no mienten
  y paleta apagada (P1, P2) · búho en la tarjeta de más arriba.
- 2026-10-18/19: K5 carrito por WhatsApp (K5-0, K5-4, K5-6, K5-7, K5-8) · cola de preguntas en una tarjeta (Q1–Q3)
  · chat sin botones salvo base de datos · K4/K4b productos (M1–M6) · Publicar = vista previa (P1, P3) · K3d (D1,
  D3, D6; D4 se queda así por decisión de Samuel) · tipos al publicar (H1, H2) · K3, K3b, K3c con sus arreglos ·
  bloque D (página caída) · tarjeta destacada de la rejilla.
- Antes: Roles (R1–R5), menús WyrdSelect, "Revisar" el plan, Modo Plan, base que se termina sola, tarjetas que
  sobreviven a recargar, sesión que se renueva, Fisio Norte N1–N3.

## 4. Siguiente, en orden (Samuel)

0. **El orden vigente está en la sección 0** (plan hasta el 31, Samuel 2026-10-25). Lo de abajo es el detalle y lo que pasa a noviembre.
1. **Cierre de B** (hecho en código, espera el check de arriba) → **roles genéricos fase 2** → mensaje en viñetas/tarjeta con
   scroll → **C** (compilar TODO src/ + páginas huérfanas como error) → **F** (almacenamiento en memoria SÓLO en vista
   previa y copias de medición, nunca en el publicado) → **E** (contrato de a un archivo, descartando el que llega cortado).
2. **Resto del bloque de tiempo** (Raw Paw tardó 54 min): pasos del Implementer en paralelo cuando no dependen;
   reparaciones que editan el punto en vez de reescribir el archivo; que el plan no pida 15 recetas por archivo.
3. **Página de producto** (antes del módulo de tienda): una URL por producto, sólo productos reales, se ve bien
   con nombre + precio + foto ilustrativa sin descripción (la IA no la inventa), plantilla de Wyrd por dirección
   con los tokens del tema. Referencias: `_extraidos/centenario-duo-hub` (`/joyeria/:id`), `s-pi-cy`
   (`/producto/$handle`), `sweet-nest-core.zip` (Papachoa).
4. **MÓDULO DE TIENDA: ELIMINADO de la cola (Samuel, 2026-10-25).**
5. **Paso VISUAL:** acomodo de 1/2/3/4… productos (2 tarjetas salieron sin centrar); bolsita en la barra de
   navegación; desplegable de variantes con el estilo del sitio; ningún panel transparente; contrastes de MonoLabel
   y del pie (créditos de Unsplash 2.67:1 y encimados en celular); fotos que no corresponden al producto; miniatura
   de la vista previa; `<div>` de SiteFactBlock dentro de `<p>`; recuadros rojos de la pantalla de generación que
   se llenan todos al terminar.
6. **Cobro — bloqueante para lanzar:** contar caché (lectura y escritura) y cobrar el brief con la generación;
   margen 0 hoy + compra de créditos ("Próximamente"; el webhook de Stripe ya existe).
   **También bloqueante para lanzar (decisión de Samuel 2026-10-21): contador/tope GLOBAL de reparaciones por generación**
   (hoy no existe: cada reparación —funciones públicas, política de filas propias, estatus sin default, enlaces, contrato—
   es de un solo intento y se cobra como cualquier llamada, sin tope común). Todavía no.
8. **Notas de Samuel (2026-10-31), sin diseñar, 9 puntos:** (1) /forge: borrar proyecto sin indicador ni aviso; poner «Eliminando…» y toast de éxito como en el hub. (2) «Aplicar» migración: el botón debe pasar a «aplicando» al instante (hoy permite doble clic). (3) Tarjeta «Esta migración destruye datos» se sale del modal. (4) Paso «puliendo los detalles de diseño» muy lento y sin diferencia visible: acelerar o quitar. (5) Mensaje final de la generación demasiado largo: acortar. (6) La IA del modal dice «cambié 1 archivo»: que diga qué hizo. (7) La tarjeta de «Migración aplicada» corta el texto: que muestre todo sin abrir el historial. (8) Tras editar, al aplicar una migración sale «no_schema_change… no reejecuto» aunque sí funcionó: cambiar el mensaje. (9) El búho del modal tapa el selector de modo (plan/automático/chat): reubicar o abrir hacia abajo.
   **N1 HECHO (notas 2 y 8, opción A):** el botón del modal pasa a «Aplicando…» en la primera línea de `runConfirm` (antes de las relecturas; el candado ya evitaba la doble ejecución). El mensaje de `no_schema_change` ya no suena a fallo («la base no dio ningún error… no puedo confirmarlo… no la vuelvo a ejecutar por mi cuenta»); la lógica fail-closed no se tocó. Quedan las notas 1, 3, 4, 5, 6, 7 y 9.
   **N2 HECHO (notas 1, 3, 7 y 9; 9 con opción A):** /forge: la tarjeta que se borra muestra «Eliminando…» y avisa «Proyecto eliminado con éxito» · la tarjeta destructiva del modal de migración contiene su ancho (nombres largos) · el resultado de migración (`[DDL_OUTCOME:]`) se ve completo en la tarjeta · el búho se esconde con el selector de modo abierto. Notas 3 y 9 sin ver en navegador. Quedan 4, 5 y 6.
   **N3 HECHO (nota 4, decisión de Samuel):** revisión visual APAGADA en construcción y edición (`VISUAL_REVIEW_ENABLED = false` en `Verifier.ts`; `true` la vuelve a encender). Las otras tres revisiones del «puliendo» (contrato, dirección, enlaces) se quedan. Sin medir tiempos: no hay línea `[Pulido]`. Quedan 5 y 6.
   **N4 HECHO (notas 5 y 6):** «Cambié N archivos» ahora lista «- Archivo: frase» con la `summary` del plan (máx. 6 y «…y N más»; sin frases queda el mensaje de siempre; `doneChangedMessage`). El cierre de la primera generación: conteos («4 secciones y 4 páginas»), panel admin+clientas en una línea, textos más cortos; «puede cancelar» y «sustituí tu versión» pasan a la consola (`[Panel]`). Se movió `buildGenerationSummary` a `utils/generationSummary.ts`. **Notas 1–9 de Samuel cerradas.**
   **N5 HECHO (Samuel, 2026-10-31):** «Nuevo proyecto» es UNA tarjeta (nombre + texto + archivos), `max-w-2xl` y `max-h-[90vh]`: cabecera fija, centro con scroll y barra de botones fija (ya no se pierde «Empezar a construir» con muchos archivos). Archivos como fichas en 2 columnas con miniatura; el desplegable del papel solo ofrece «Que Wyrd decida» y «Logo» (inspiración/otro siguen entendidos por dentro, ya no se ofrecen). Sin ver en navegador.
   **N6 HECHO (carga de /forge, opción 1):** (1) cambiar de pestaña ya no recarga: `ForgeDashboard` depende de `user?.id` y `AuthContext` conserva el objeto de usuario y no vuelve a pedir el perfil si el id es el mismo; (2) la lista llega SIN `preview_html`, cada tarjeta lo pide al entrar en pantalla (`previewLoader`, 3 a la vez, caché por proyecto+`updated_at`); (3) resúmenes en 1 petición (`getProjectSummaries`); (4) la lista se recuerda en memoria y se revalida en silencio. No medido en tu red. Opción 3 (miniatura PNG guardada al guardar) queda en cola si sigue lento.
   **Z7 HECHO (STOP de la 2.ª generación, antes de «Tu Prompt»):** (1) la ficha no lleva HTML/URLs de imágenes: prompt + `cleanAssetMarkup` deja el nombre del archivo; una regla «archivo:» que el material no dice pasa a «cliente» o «propuesta»; (2) regla 4b ignora assets propios (storage de Wyrd) e imágenes; (3) tras «(», «, comillas y «—» es inicio de frase, y «PDFs/CTAs» no son nombre; (4) el 409 era de Z2: el PATCH de papeles iba antes de la espera. Ahora la espera se crea con `uploads` (PUT) y un guardado fallido avisa en consola. **Pendiente: tu corrida (la 2.ª generación entera).**
   **Z8 HECHO (la 2.ª generación falló por una imagen):** lectura del material con 1 reintento ante errores pasajeros (timeout de descarga aunque venga como 400, 408/429/5xx/529), de a 4 a la vez; una IMAGEN que no se lee ya no detiene la generación (se usa con su papel; «logo» en el nombre → logo, si no ilustración; el mensaje final lo dice); un PDF sigue deteniendo. Solo el material (`tolerateImages`); el chat sigue deteniéndose.
   **DIAGNÓSTICO `forge_intent_log` 400 (solo lectura, DB principal de Wyrd, esquema vía descripción de PostgREST):** `intent_type` e `intent_risk` son `text NOT NULL` sin default y `AIOrchestrator.logStandaloneFailure` (fila de «el brief se detuvo», por ejemplo `MATERIAL_FAILED`) NO las manda → 400 y se pierde esa fila. Las demás rutas de `logIntent` sí las mandan. Arreglo pendiente de OK: mandar `intent_type`/`intent_risk` en ese camino (p. ej. el tipo de fallo conocido o `unknown`). Otras NOT NULL: `project_id`, `user_prompt`, `affected_files` (ya se mandan).
   **Z9 HECHO (`37a7673`, cierra 6D) + notas (`e1dd687`):** solo panel de admin → sin enlace público (el mensaje final dice «entras por /login»); con clientes/roles el enlace va en el menú o dentro del contenedor del header, nunca suelto; cuentas dejan el espacio del header fijo (`headerOffset.ts`); tarjetas del chat con listas en texto blanco (`CardText`, incluido el error de SQL); `factsReviewed` sin ejemplos fijos. Notas: la espera de la ficha = pantalla de «Generando» (un solo paso real), la IA escoge el estilo (sin miniaturas; `DirectionPicker` queda sin usar), «Ver lo que falta» junto a «Editor».
   **E-B HECHO (6E, claro u oscuro):** `baseBackground.js` decide el fondo: pedido → estética del material (probado con el texto real del brief de Priority) → `TONE:` de los PDFs → color de marca con papel de fondo. El lector anota `FOR:` en imágenes y `TONE:` en documentos. Fondo claro de una imagen: el navegador mide 4 esquinas (`imageCorners.ts`), marca `[fondo-claro]` en la nota de DESIGN.md y `lightArt.js` escribe una regla de CSS por archivo (multiply en sitio claro, panel claro en oscuro). Lint `dark-blocks` (máx. 2 en sitio claro). Logo claro: nota automática + pregunta en Pendientes. Desvío: la evidencia mostró la ilustración como `<img>` suelto, no BrandPhoto, por eso es CSS por archivo y no una versión nueva de BrandPhoto. Sin verificar con la IA real ni en pantalla.
   **E-A HECHO (6E, piezas de función, b12d7cd):** kit `funcion` (LeadForm, ChoiceChips, useUtm, PreselectLink, StickyCta; sin cliente de base, probadas con el catálogo y vitest); con lead_form se ofrecen las 5, las otras 3 funciones solo el botón fijo; lint `lead-form-handmade` / `lead-select`; regla de la tabla de leads (UTMs, correo opcional, interés de una sola lista `src/data/leadInterests.ts`) en el Architect; aviso de privacidad bloqueante: `site.json.privacyUrl`, campo en Datos del negocio, Publicar sin «de todas formas». Falta/limites: solo ENLACE (un PDF subido es privado y no tiene URL pública), el modal del chat no, el panel de leads no se tocó (¿muestra UTMs?), la regla de la tabla es texto al Architect, no código.
   **E-C HECHO (6E, anatomía):** `repeatedBlocks.js` detecta con código el molde que un documento repite ≥3 veces (etiquetas «LA HERRAMIENTA» / «Herramienta:»), probado con el texto real del folleto y de Servicios (5 áreas); Wyrd escribe `src/data/areas.ts` tal cual (con imagen por nombre de archivo), DESIGN.md lleva el contrato (★ destacado, ◆ acordeón, PreselectLink), lint `block-data`, y «Tu Prompt» muestra la tabla del molde. Límites: de dos documentos usa el de más texto (no fusiona folleto + Servicios), «texto ampliado» solo si un campo pasa de 40 palabras, nada impide que la IA edite el archivo de datos después, y con transcripciones sin líneas en blanco el detector puede no verlo.
   **E-D HECHO (6E, firma con movimiento) · CIERRE DE 6E:** `signatureMotion.js`: si la firma nombra un archivo del cliente con proporción ≥ 4:1 el código elige `firma/LineReveal` (clip-path 1.6 s, una vez, quieta con «reducir movimiento»); foto 3:2 o sin medidas → estática. `firma/StrokeDraw` está en el catálogo pero no se elige solo (Wyrd aún no mete el SVG del cliente inline). Puntos tocables solo si el lector dio `POINTS:` y hay bloque repetido con los mismos títulos (si no, ninguno). Vitest con el código real de las piezas. Cierre 6E: E-B `9c2be9a`, E-A `b12d7cd`, E-C `ba685d0`, E-D (este). Marcas en consola para la 3.ª generación (W1–W11, la corre Samuel): `[Fondo] base …`, `[Arte] ilustraciones con fondo claro`, `[Bloques] molde repetido`, `[Firma] firma/LineReveal …`.
   **CIERRE DE PENDIENTES 6E (3c36f4d, 7d43668, este):** (1) aviso de privacidad: en Datos del negocio ahora se SUBE un PDF (se hace público solo ese archivo, `setAssetVisibility`) o se pega un enlace; el bloqueo de Publicar ya estaba. El chat solo lleva al mismo panel (botón del aviso), no captura el enlace escrito. (2) `StrokeDraw` se elige solo con un SVG con trazos: el navegador lee su texto, `svgSignature.js` lo vuelve `SignatureArt.tsx` (rechaza script/style/image/use/text/href/on*), probado con el compilador real. (3) `logStandaloneFailure` manda `intent_type`/`intent_risk`: se acaba el 400 de forge_intent_log.
   **E-C2 HECHO (antes de la 3.ª generación):** las lecturas REALES de Haiku (leídas del almacén privado, proyecto 3b4b951f) vienen en Markdown y el detector NO las veía (ni folleto ni Servicios). `normalizeForBlocks` quita Markdown, sangrías, renglones vacíos repetidos y los encabezados con número («PRIORITY / AUTO 04»); título y frase en el mismo párrafo se separan en el primer renglón con mayúscula; un valor nunca lleva el encabezado de otro elemento. Fixtures reales: `folleto.reading.md` / `servicios.reading.md`. De paso: en `baseBackground` una frase fuerte pesa 3× una suave; `svgSignature` rechaza nombres de atributo fuera de /^[a-zA-Z][w:-]*$/.
   **6E-F HECHO (3.ª generación de Priority, STOP):** Y1 el plan se limpia antes de ejecutar (paso sobre sí mismo, pasos que no existen, ciclos) y ningún paso se queda sin ejecutar en silencio (segunda fase sin dependencias; lo que falle sale en el mensaje); secciones creadas sin montar → Index lo arma Wyrd, sin IA, en el orden del plan. Y2 `src/data/<bloque>.ts` sale del plan y se repone desde el original tras IA y reparaciones. Y3 la revisión de hechos no toca frases literales del material/ficha. Y4 el «pedido» de fondo lo calcula el código sobre lo que escribió el dueño. Y5 `later` sin notas internas ni cortes a media palabra, `lead_form` conserva su panel; «Tu panel está listo» solo con ruta de panel en App.tsx; «N secciones» cuenta las montadas. Se quitó la tabla del molde de «Tu Prompt» (el detector sigue). Y6 solo diagnóstico, informe aparte.
   **Y6 CERRADO (diagnóstico confirmado):** el trigger `forge_files_count_sync` (INSERT/DELETE) suma 1 a `forge_projects.file_count` (nadie lo lee); las creaciones en tanda hacen cola en esa fila y el rol `authenticated` corta a los 8 s (57014). Por eso `package.json` nunca se guardó. HECHO: `useProjectFiles` reintenta (57014/5xx/red: hasta 3 reintentos con espera) y, si aun así falla, aviso visible con el nombre del archivo. TRIGGER BORRADO (frase tecleada; migración 20240114, verificado: solo queda `forge_files_updated_at`; la función se queda).

7. **Bloques con diseño pendiente:** (Wyrd en móvil: ELIMINADO 2026-10-25, no va a existir)
   "Actualizar kit" (aplicar la versión corregida a proyectos no personalizados); principios de Refero (rol
   del acento, titulares 400-500, lienzo ≠ blanco, neutros teñidos, 2 radios, un botón relleno por sección,
   composiciones); Logo (sacar colores + menú, pie, favicon); retomar la generación si se cierra la pestaña
   (`pending_generation`); kit de cuentas (si no entra en B); 50–100 variantes de diseño mostrando 2.

## 5. Notas abiertas (cortas)

- **Tarjeta del chat que "tiembla" tras aplicar la migración (Samuel, 2026-10-21, 3.er intento del check):** error visual. La tarjeta
  donde Wyrd muestra la respuesta se mueve/parpadea después de aplicar. Sin investigar (¿re-render por el mensaje de resultado?
  ¿la tarjeta crece al llegar el aviso de seguridad?). Va al bloque VISUAL (sección 4, ítem 5). **Dato de Samuel:** tiembla
  MIENTRAS se muestra el resultado, antes no; al volver a entrar ya NO tiembla (intermitente; sólo anotado, sin investigar).
- **Valores del formulario ≠ valores que la base acepta (3.er intento del check, 2026-10-21):** el formulario mandó `pilates-mat` (el id
  del dato) y la función `crear_reserva` de la IA sólo aceptaba los NOMBRES ("Pilates Mat"): `P0001 La clase "pilates-mat" no es
  válida`. Doble problema: (a) código y base no coinciden en valores; (b) la IA puso en la base una lista cerrada de clases
  (en la función y en un `check`), y si la dueña agrega una clase nueva las reservas fallan. Los valores no se ven sin IA
  (columnContract lo declara). **Hecho (2026-10-21):** `valueContract.js` lo arregla SIN IA cuando los dos lados son texto leíble
  (lista `not in (…)` de la función + `<option value={c.id}>` de un arreglo de `@/data` → cambia a la propiedad cuyos valores sí
  están en la lista; si el archivo usa el valor en un `find`, o ninguna propiedad coincide, se reporta y va a la reparación con IA);
  probado con el sitio REAL (`server/fixtures/pilates/`) y Postgres real. La receta `nebu-public-form-function` ahora dice: nada de
  listas fijas de datos del negocio en la base (sólo el largo) y el `value` de cada opción = lo que acepta la función.
  **Camino de insert directo (2026-10-22, mismo comparador):** `check (x in (…))` de `create table` y de `alter table … add
  column / add constraint` contra `.from('t').insert/upsert({ x: form.x })` (literal o `const payload = {…}`); probado con Postgres
  real. **Pendiente (Samuel: así se queda):** los valores que vienen de la base (opciones leídas de una tabla) no se ven.

- **Búho:** que la mirada siga SIEMPRE al mouse (hoy a veces no) y una animación pequeña al hacerle clic; si sale
  la caja "Falta una llave", el búho va arriba de ella; el búho tapa el inicio del texto de la tarjeta.
- **Migración `create_clients` falló en el check 3 (2026-10-21):** `relation "clients" already exists` en una base
  RECIÉN creada (proyecto 5485f166). La cuenta (`wyrd_accounts`) sí se aplicó. Causa NO verificada: nada en el repo
  crea `clients`; el `.env` local apunta a otra base y no vi el SQL quitado. Hipótesis: el archivo crea `clients`
  dos veces, o la IA escribió dos migraciones que la crean. Necesito el SQL (historial de versiones) para decidir si
  hace falta una revisión previa de "create table" repetido / sin `if not exists`.
- **Presentación (2026-10-21; el 1.er intento falló porque la pantalla de la primera generación y su mensaje van
  por `StudioEngine`, no por `ChatInterface`; corregido en el 2.º, por checar):** (a) línea "Puliendo los detalles del diseño…"
  en la pantalla de generación al empezar contrato/dirección/enlaces/revisión visual (fase `polishing`);
  (b) el mensaje final pone un aviso por viñeta (avisos separados por `\n`); (c) la tarjeta de la migración (DDLCard)
  ya no muestra "0 archivos modificados, 0 pasos" cuando no trae datos del turno (Samuel: pasa en la 1.ª tarjeta
  tras generar, la de base de datos; la causa de que falten los datos NO está investigada); (d) Roles oculta
  Nombre/Teléfono si el rol no tiene ficha. Mundos: con reparaciones largas aparece "Puliendo…" y se completa;
  el mensaje se lee en líneas; la tarjeta de BD sin línea de ceros; Roles de un sitio sin ficha sin esos dos campos
  y con ficha (como Fisio) los sigue mostrando.
- **Chat:** "No hay acceso al panel de admin, créalo" → "el proyecto compila y no encuentro errores" (el chat no
  razona sobre lo que falta); una pregunta escrita por la IA dentro de una respuesta normal no la ve la cola de preguntas;
  `[IntentClassifier] Failed to classify: AbortError` al pulsar una sugerencia (posible envío doble).
- **Formularios:** ejemplos grises que parecen datos ("222 123 4567" → "Ej.: …"); WhatsApp con mensaje por defecto
  (`wa.me/…?text=`), decidir quién lo escribe; editor de código: "Guarda o descarta" al salir con cambios.
- **Tutorial:** los bordes punteados son datos o botones que faltan (no se ven al publicar); login y panel sólo se
  prueban en el sitio publicado; el resto del panel debe poder recorrerse en el editor.
- Nada de "[ SCROLL ]" en ningún sitio (catálogo "nunca" + regla del revisor).
- Detección de "construir desde cero" por `'App Name'` en el Header es frágil → usar hasBuiltProject.
- Architect sin streaming: límite 10 min por intento.
- Contar cuántos proyectos usan cada dirección (columna en `forge_projects`).
- Vertigo: formulario publicado que falla e inserta `status: approved`; `banxico-exchange-rate` bloqueada por
  CORS; `customer_reviews` 404.
- Paletas con acento igual al principal (6 de 161): ¿recuperar el acento original de la nota? (decisión de Samuel).

## 6. Calidad de la IA (pendiente)

- **Plan de evaluación** (después de la sección 2): proyectos reales de Nebu como vara; una corrida grande y
  exigente; skills/plugins (Taste Skill con A/B). Incluye **modelos 3D con animaciones** (capacidad nueva).
- **Patrones:** vigilar si el clasificador pide de más (hasta 8); webhooks de Stripe necesitan desplegar con
  `verify_jwt = false`; RAG bloqueado hasta agentes de IA en los sitios; señal "estás en el preview" para recorrer
  el panel; copia vieja en `forge_patterns` (sólo añade).
- Copias guardadas (PDF/foto) también al construir, no sólo al responder.
- Detectar cuando lo pedido YA EXISTE y decirlo (necesita fixtures vírgenes).
- Textos de tablas en inglés en un sitio en español; un solo idioma de columnas.
- Revisor de migraciones del mismo lote (tabla creada dos veces; políticas con columnas que no existen).
- Huecos de la revisión de tipos: los cambios rápidos no pasan por ella; `vite.config.ts` no se revisa.
- Reparaciones sin IA en observación (apóstrofo, nombre de exportación): si reaparece un `'` visible, revisar
  `[Verifier] arreglo sin IA`.
- El sitio generado no trae enlace visible a "Iniciar sesión" (clínica 1784bf54).
- `date-fns/locale` hace lenta la compilación (esm.sh); que el preview reuse lo que ya compiló el Verifier.

## 7. Producto e ideas sin diseño

- **Rediseño completo del CRM (Nebu Studio) con sus 7 `<select>` nativos — ARRANCA EL SÁBADO 2026-10-31** (sábado y domingo; muchas ideas, pero son conectores). Wyrd y el CRM siguen separados.
- Dictado por micrófono en el chat.
- "Nuevo proyecto": cambiar el paso de colores por "¿Tienes archivos relevantes?" (brandbook, logo, PDF).
- Correos con la marca del sitio (confirmación, bienvenida, recuperar contraseña). **Invitación por correo**: hoy el
  admin que crea el dueño en Roles lleva una contraseña tecleada por el dueño; con invitación el cliente pone la suya.
- Riesgo bajo anotado (2026-10-20): `express.json` sin manejador de errores propio; un cuerpo JSON mal formado podría
  imprimir un fragmento en un error. La contraseña del alta (Roles) no pasa por ningún log del código (verificado).
- "Prompt refiner" dentro de Wyrd antes de crear el proyecto (falta un PDF de ejemplo).
- Catálogo de componentes revisando licencias. Tutorial para desarrolladores (con mockup).
- Agentes de revisión: protección contra regresiones con sandboxes del servidor (nunca service_role); SEO;
  velocidad.

## 8. Seguridad

- Deep scan (S4): botón opcional con IA en Ajustes → Seguridad (sugiere, no bloquea).
- Políticas duplicadas en `profiles` (DB principal): borrarlas es DDL destructivo (frase tecleada).

## 9. Cuando Wyrd sea público

- Dominios por Vercel: conectar uno propio (DNS y aviso) y luego comprar; quitar el código viejo de Cloudflare.
- Quitar los botones "Próximamente" (Dictar, Comprar créditos).
- **Calidad de los sitios + cumplimiento legal:** que no parezcan plantilla; aviso de privacidad (ARCO), términos,
  cookies, terceros y uso de IA, borrar cuenta y archivos, almacenes privados, sin testimonios falsos, cancelar
  fácil, darse de baja, precios con IVA e identidad (PROFECO), WCAG 2.1 AA, menores, licencias, avisos por giro, IA
  ante autolesiones. Falta decidir qué se genera solo, qué revisa el agente y qué bloquea publicar. **Samuel 2026-10-25: queda ANOTADO, no entra antes del 31.**

## 10. Aparcado / sin confirmar

- Aparcado hasta lanzar: botón de aprobación cuando el guard RLS no leyó el SQL; auditoría del pipeline de
  publicación; D-2 (SQL automático sólo si añade, ABSOLUTO ÚLTIMO); Dyad en un clon (`src/pro` NO SE LEE); rotar
  `ADMIN_BOOTSTRAP_SECRET`, ubicar `sb_secret_`, `SUPABASE_MANAGEMENT_TOKEN`; auditoría técnica externa.
- Sin confirmar: `/api/admin/bootstrap-db` (quitar comentario "TEMPORAL"); `graphify-out/` (¿commit o
  `.gitignore`?); `graphifyy` en dependencies; Node 22.12.0 en el build de Render; pantallas oscuras en modales
  claros; G-3 sin prueba automática; pruebas intermitentes de `wyrdDialog.test.tsx` (lentitud bajo carga, pasan
  solas); `InspectorPanel.tsx` sin uso (¿borrar?).

---

## Decisiones permanentes (no volver a discutir)

- **Preview:** el destino final son sandboxes en el servidor (estilo Lovable), cuando el software esté casi
  completo. Hoy: librerías curadas dentro del navegador.
- **Preview = publicado:** el sitio publicado se construye con el mismo motor de estilos que el preview, con las
  fuentes del DESIGN.md.
- **El sandbox del editor no se toca:** el login real sólo funciona en el sitio publicado.
- **Arquitectura de Nebu:** cada proyecto = sitio público + panel de admin con sesión SIEMPRE + a veces panel de
  cliente. "Con sesión" incluye clientes, así que leer los datos de todos sólo con tener sesión es una fuga.
- **Seguridad:** sólo lo GRAVE bloquea publicar. Los arreglos van como migraciones nuevas.
- **Llaves de servicios:** viven sólo en el servidor del proyecto. Wyrd no guarda copia ni vuelve a mostrar el
  valor. Las `SUPABASE_*` no se muestran.
- **Archivos y fotos:** en el almacén de Wyrd, no en el de cada proyecto. JPG/PNG se convierten a WebP.
- **Favicon:** se aplica al publicar; el código del proyecto no se toca.
- **Fotos adjuntas:** las lee una vez un lector (Haiku). NO se hará que todo el proceso vea la imagen: el lector
  quedó fiel.
- **Revisión de tipos al publicar:** la hace Vercel. Sin Render Starter: se queda el cómputo ya pagado.
- **Sin marcas de infraestructura:** sólo se nombra al proveedor cuando el usuario conecta SU cuenta (GitHub,
  Stripe).
- **Ventanas propias de Wyrd**, nunca los avisos del navegador (hay una prueba que lo vigila).
- **Avisos (toasts) de Wyrd** en blanco con rojo, separados de los del CRM.
- **Wyrd y Nebu Studio (CRM)** siguen separados.
- **Patrones (2026-10-12):** una sola lista oficial, `src/services/patterns/registry.ts`. Render copia a
  `forge_patterns` los activos que falten al arrancar (sólo añade; desde China Google no responde). Cada paso
  de la construcción recibe sólo los patrones de su archivo (`patternRouting.js`); `npm test` revisa que
  ningún patrón cree su propio cliente, abra políticas o deje decidir roles/precios al navegador.
- **Panel de admin Nebu:** las tablas del panel se protegen con `has_role(auth.uid(), 'admin')` en la base;
  las funciones de servidor sólo para cuentas, roles, cobros y secretos (regla 9).
- **Tipo de negocio:** lo decide la IA una vez al crear el proyecto y se guarda en `forge_projects.design_types`.
- **Base de datos de cada proyecto (2026-10-12/13):** se crea sola cuando el plan la necesita (migraciones o
  funciones de servidor); Supabase Pro ≈ 10 USD/mes por base. La dirección se guarda en cuanto Supabase acepta
  crearla y cada paso se completa solo si falta (server/ensureProjectDb.js). Borrar el proyecto (papelera o
  Hub) borra antes la base, tecleando el nombre; nunca la base principal. "Bases sin proyecto" (dashboard,
  sólo admin) sólo lista: borrar huérfanas es decisión humana, en Supabase.
- **Búho de Wyrd = la imagen de Wyrd; desde 2026-10-13 sólo 3D** (modelo de Samuel, `three`, carga diferida;
  el 2D se borró). En el chat vive posado: centro de la barra sin tarjeta, esquina IZQUIERDA de la tarjeta de
  turno (150 px; 260 px en la pantalla de generación, 120 px en el aviso); **vuela sólo dentro del chat**, entre la barra y la tarjeta. Estados: escucha, lee, vuela (construye),
  éxito ~2.5 s con el Resumen → habla, error 3 s con Error/Seguridad, Cancelado = reposo, dormido a los 60 s.
  También en la pantalla de generación y en "Tienes algo pendiente". Sin WebGL no hay búho (no queda 2D). Las
  demás cargas (abrir proyecto, login, dashboard) siguen con el búho de líneas.

- **Módulos de infraestructura (2026-10-20):** categoría propia, distinta de los kits. Sólo se instalan si el candado lo
  permite; sólo importan `{ supabase } from '@/lib/supabase'`; SQL idempotente, versionado, sin `DROP`; la IA no
  escribe sus archivos. Lo "ya instalado" sale del manifiesto `src/modules/manifest.json`, no de buscar palabras en
  el código. Las migraciones `<sello>_wyrd_*.sql` son de Wyrd y no se renombran. El primer admin se crea en
  Ajustes → Base de datos → Roles (servidor + llave de servicio). La tienda se eliminó de la cola (2026-10-25).

## Hecho (una línea; el detalle está en git)

- 2026-10-21: cierre de B en código (`71b5026`…`667bee7`): formularios públicos (revisor + función segura + B-2), guards de funciones, recetas con versión, tablas del panel de cliente, rutas/enlaces por idioma, reintento del SQL de un módulo, roles genéricos fase 1. Barra de páginas del preview: ya leía las rutas de Wyrd en proyectos nuevos (el pendiente estaba obsoleto).
- 2026-10-19: estilos al reabrir (`bce1b10`) · paleta restringida sin IA (`4d8c9b0`) · avisos que no mienten
  (`59d9cfa`) · D2 páginas (`d190ec5`) · colores shadcn en el tema + moneda (`d65aa9c`) · búho arriba (`cc513da`).
- 2026-10-18: cola de preguntas (`31be989`) · K5 carrito por WhatsApp (`a092c72`, `7ad6894`) · K4/K4b productos ·
  chat sin botones (`1ac97cc`) · bloque D · Publicar = vista previa · K3b–K3d · H · galería y rejilla.
- 2026-10-16/17: candado de infraestructura · K2/K3 datos reales o pendientes · reintentos (bloque A).
- 2026-10-12/15: direcciones de arte y kits, revisión visual en el navegador, Roles, base que se termina sola,
  plan sin tope, patrones Nebu, tarjetas que sobreviven a recargar, Modo Plan.
- 2026-10-05/08: archivos y adjuntos, llaves "como Lovable", ventanas propias, preview = publicado, favicon.
- Septiembre–octubre: publicar en Vercel, agente de seguridad S1–S5, guards RLS/DDL/borrados/código de cliente.

   **Mundos del check (proyecto NUEVO tipo Pilates, modalidad clientes; comparar `index-*.js`):** consola `[Módulos] instalados (sin IA): … client-panel` y `[Panel] páginas del panel de cliente`; menú con «Mi cuenta» y login → `/cliente`; Ana ve SUS reservas, Eva «Aún no tienes reservas.»; desde la consola del navegador `from('reservas').select()` con Ana = sólo las suyas, sin sesión = 0; Ana cancela una futura (estado cancelada, confirmación en la tarjeta); id ajeno/ya cancelada/pasada/sin sesión = rechazo; sitio solo-admin SIN «Mi cuenta»; Crumb and Hearth sin cambios; página personalizada no se reescribe. **Cambio vs. lo pre-registrado:** columnas internas (`notas_internas`…) se ocultan y el chat avisa (NO hay aviso en el panel de Seguridad). **STOP:** Ana ve/cancela algo ajeno, UPDATE directo de la clienta, «Mi cuenta» en solo-admin, módulo en proyecto viejo, llaves en logs. **Límites:** RLS no limita columnas; sin cerrar sesión en el panel; llaves a otras tablas no se muestran (ids ilegibles); el wiring del orquestador sólo lo prueba el check; si la IA igual escribe su propia página de cliente, Wyrd no agrega la suya.
## Revisor automatico, Bloque 1 (HECHO, falta check)
- Reglas en UN modulo: `src/utils/wyrdChecks.js`; `qa/wyrd-checks.mjs` es solo un envoltorio. priority_3 = 13 errores/5 avisos (identico al original).
- `Verifier.repairSiteChecks`: tras los repairs y antes de pinWyrdData; max 2 vueltas, descarta la que mete errores nuevos; aviso al dueño en lenguaje simple (`orch.checksLeft*`), detalle en consola `[Checks]`.
- Tipos: ya corren en `Verifier.verify` (typePhase); atrapa `area.lineX` (TS2339) y el revisor tambien (campo-inexistente).
- Pendiente: Bloque 2 (reglas B1-B9 en el prompt del generador) y 3 (A1-A9 en el refinador). La via simple (runSimpleLane) aun no llama al revisor.

## Revisor automatico, Bloque 2 (HECHO, falta check)
- Reglas B1-B9 como bloque "SITE QUALITY RULES" en `promptRules.ts` (prefijo cacheado de todos los pasos). El revisor sigue siendo la garantia.
- B3 adaptada: si el dato lo genera Wyrd (areas.ts, pinWyrdData lo repone) la IA no agrega campos, los deriva en el componente.

## Bloque 2 corregido (HECHO, falta check)
- B3: presentacion (lado, numeracion, delays) se deriva; lo que describe algo real (posicion, opciones, precios, fechas) no se inventa: la pieza se omite. lineX va por Bloque 3 (campos extra en la ficha).
- B6: UNA bandera `sheetAllowsStock(DESIGN.md)` (clientSheet.js). Ficha prohibe stock = sin pool en DESIGN.md + toda URL de stock es error; si no, solo vale el pool. priority_3: DESIGN.md traia pool Unsplash CONTRA su propia ficha; ahora el hero sale error.

## Bloque 3a (HECHO, falta check)
- Refinador: prompt + `enforceSheet` con A1 (por definir), A2 (preguntas sin pedir archivos; las propias de Wyrd conservan "súbelo"), A3 (sin huecos/proximamente en Estructura), A7 (letras/colores fuera de Hechos), A9 (origen "archivo" falso -> propuesta). A8: sin pregunta "dato" sobre lo que la experiencia necesita.
- A6 en `blocksTs`: solo campos "Etiqueta: texto" (mayuscula inicial + punto de etiqueta corta); comentario de areas.ts cambiado.
- A7: `FONT_EQUIVALENTS` + Proxima/Helvetica(Archivo)/Futura; linea informativa en Tu Prompt (`fontSubstitutions`). Inter/Figtree no estan en BRAND_FONTS: pendiente decidir si se agregan.
- 3b (campos extra en la ficha: interes) pendiente; lineX fuera hasta que el lector dé puntos.

## Bloque 3a+ (HECHO; falta corrida real del refinador)
- Refinador recibe UPLOADED FILES (nombre, papel, medidas); revisor: aviso `asset-sin-usar` ("No usamos tu imagen X"); "a definir" de boton/confirmacion/CTA -> valor concreto (propuesta).
- Corrida real con IA bloqueada desde esta PC (Anthropic 403): la hace Samuel en Render y pega la ficha de Tu Prompt. 3b NO abierto.

## A1 corregido (HECHO; falta repetir Tu Prompt)
- La corrida real de Priority mostro que A1 borraba "ayudamos a definir..." del cliente (tarjeta Vida). Ahora solo marcadores ("por definir", "texto a definir", ": a definir") y solo en lineas "propuesta". Test con la frase real.

## A4/A7 ajustados (HECHO)
- A4: la ficha corrige la extension de un archivo subido (.png -> .webp) si es unico (`fixAssetNames`). A7: un solo aviso por familia de paga. Helvetica se queda: sale del texto leido.

## Bloque 3b (HECHO, falta check)
- A5: `interes` por elemento en areas.ts = opcion EXACTA del selector de la ficha ("Campo selector ... opciones: A / B"). Lo calcula el codigo (`formOptions`/`interestFor`/`withInterests`), no la IA; sin selector o sin emparejamiento no hay campo. No se pinta como texto; el contrato de DESIGN.md manda `interest={item.interes}` (antes decia interest={title}, origen del bug de la 3a generacion).
- lineX sigue fuera (decision de Samuel) hasta que el lector de los puntos.

## 3b ajustado con la 4.a ficha real (HECHO)
- Selector: acepta "opcion/opciones" y recorta "(obligatorio)"; A2 con tildes ("subelos"); nota interna propuesta "equipo de diseño / fuera de esta hoja" fuera de las reglas. Preguntas de CRM en Falta saber se quedan (decision de Samuel).

## 3b/ficha ajustes con la 5.a Tu Prompt (HECHO)
- Consola real: regla 3 borro las 5 tarjetas. Causa: etiquetas tras "|" (Titulo, Subtitulo...) leidas como nombres propios -> degradada a propuesta -> borrada por el digito de "TARJETA N". Arreglo: "|" no abre nombre propio; numeracion de estructura (Tarjeta/Paso/Seccion N) no cuenta como cifra; log del motivo de cada degradacion ([Ficha] pasada a propuesta).
- Selector del formulario leido por forma (3 redacciones reales), no por palabras.

## Antes de la corrida final de 6D (HECHO)
- Auditoria offline: cadena real folleto+servicios -> areas.ts con interes y A6 correcta. Arreglos: imagen de cada area desempata por nombre mas especifico (vida.webp, no linea-de-vida.webp); el revisor es fail-open (si falla, la generacion sigue).
- PENDIENTE (no se arregla en este ciclo): errata "riegas" del Folleto se publica tal cual; Proxima/Helvetica salen de la lectura de la IA; A9 "No sé aún" marcado archivo; lineX hasta que el lector de puntos; la via simple (runSimpleLane) no llama al revisor; indices duplicados en forge_files; Inter/Figtree no estan en BRAND_FONTS.

## 6D CERRADO (4.a generacion de Priority, 1-nov; proyecto af4d81fe)
- OK verificado en la base: 81 archivos guardados (package.json si, sin 57014); areas.ts con `interes` en las 5 areas y vida.webp en Vida; revisor CLI sobre lo guardado = 0 errores; footer con getFullYear; Index monta las 6 secciones; 5 tarjetas en Tu Prompt.
- NO ARREGLADO (anotado): pill "AHORRO," (AreasSection usa titulo.split(" ")[0]); font-mono en etiquetas (solo AVISO, no se repara); claim inventado "asesor independiente" (IntroSection) nacido de una linea de Estructura que describe intencion ("Esta sección refuerza que..."); "Priority ®" en footer sin confirmar el titulo; logo duplicado header+hero; sin log positivo cuando [Checks] sale limpio.
- Antes ya anotados: errata "riegas", Proxima/Helvetica por lectura IA, "No sé aun" marcado archivo, lineX, via simple sin revisor, indices duplicados forge_files, Inter/Figtree.

## 6D · aclaraciones de Samuel sobre la 4.a generacion
- La frase "Priority no es una aseguradora" es FALSA: Priority si es aseguradora. El Brief decia "no una aseguradora MAS" (marca solida, no una mas); la IA lo leyo mal y la ficha lo etiqueto "archivo". Pendiente de sistema: lineas de Estructura que describen intencion ("Esta seccion refuerza que...") no deben llegar al sitio como copy.
- Bloque "Acompañamiento en seguros y ahorro" + texto legal no queda centrado (IntroSection/AcompañamientoSection). Font-mono y logo duplicado: a Samuel no le molestan. El ® si se pregunto en Falta saber (mi error al decir que no).

## Fix post-6D (HECHO, sin check por decision de Samuel)
- Centrado: causa = `p { max-width }` en theme.css dejaba el <p> pegado a la izquierda dentro de text-center. Ahora `:is(.text-center, [class*="text-center"]) p { margin-inline: auto }` en la capa base (directionTheme.js).
- "No es una aseguradora": refinador (prompt + regla A10 quita lineas de Estructura que describen intencion) y generador (nunca afirmar lo que el negocio ES o NO ES si el cliente no lo dijo). Resuelve los pendientes de intencion/claim.

## CIERRE DE SESION (1-nov-2026)
- 6D CERRADO y fixes post-6D subidos (ultimo commit de codigo 6e3be5f). Nada pendiente a medias en el repo.
- SIGUIENTE: CRM de Nebu Studio, sesion nueva. Empezar leyendo la seccion 7 de este archivo y el CRM existente; diseño en frio primero. Wyrd y el CRM siguen separados.
- Pendientes de 6D anotados arriba (no urgentes): errata "riegas", Proxima/Helvetica por lectura IA, "No sé aun" marcado archivo, lineX, via simple sin revisor, indices duplicados forge_files, Inter/Figtree, log positivo del revisor.

## CRM 3-nov: permisos, pagos al equipo, estados de carga, transferencias (HECHO, CHECADO por Samuel 5-nov; migraciones 38 y 39)
- Roles recortados (vendedor sin Pagos/Proyectos/Forge, dev sin Deals/Proyectos, cliente solo 5 pantallas); Forge protegido en el servidor de rutas; Finanzas+Pagos en una; sin panel de diseñadora.
- Pagos al equipo (dev y vendedor; finanzas administra): migracion 38. Cobros del plan solos al ganar + transferencia con comprobante + datos bancarios: migracion 39 (se capturan en pantalla, no estan en el repo).
- Estados de carga (Button loading, FilePicker, Skeleton) en todo el CRM; Resumen del cliente rehecho; bug de ceros en «Mis finanzas» = tarjetas sumaban por proyecto viejo.
- PENDIENTE: check conjunto (CHECK_MANUAL seccion 14). Regla tres/dos/contado de los cobros es decision mia (ver 14.12): confirmar con Samuel.

## 4-nov: admin, factura, Google, formulario sin base (HECHO, CHECADO por Samuel 5-nov; migracion 40)
- Admin Proyectos = tarjetas de proyectos vendidos; clic abre el proyecto completo (el del dev). Datos bancarios plegados. «Requiero factura» con RFC/razon social/CP/regimen/uso CFDI viaja con el comprobante y avisa a admin+finanzas. Samuel debe aplicar `supabase/migrations/20240140000000_crm_invoice.sql` (DB principal).
- Dominio ahora `nebustudio.app` (correo sigue `.com`). Marca de Google VERIFICADA. Paginas `/privacidad` y `/terminos`. Login con boton oficial de Google (GIS, `signInWithIdToken`, `VITE_GOOGLE_CLIENT_ID`); respaldo por Supabase hasta pasar G1-G4, luego quitarlo y borrar `supabase.co` de dominios autorizados. Popup en blanco en `gsi/transform` = COOP `same-origin` en `server.js`; cambiado a `same-origin-allow-popups`, falta check.
- SIGUIENTE (Bloque 3 Forge, decidido por Samuel): landing con formulario simple NO crea base. Pregunta fija «¿A donde llega el formulario?»: A) abre WhatsApp, B) correo, D) panel con base (solo si el pedido pide panel/historial). El correo debe llegarle AL CLIENTE FINAL (dueno del sitio), NO a Samuel. B = servicio de formularios (sugerido Web3Forms; falta confirmar), sin llave el sitio avisa y no dice «enviado». Quitar de `briefQuestions.js` la frase «Wyrd guarda los envios en su base». Mundos 3a-3h en el chat de 4-nov; check aparte.
- Tambien despues: Google Calendar/Meet + recordatorios programados + conectores (C2/C3), y la landing de agenda de Nebu como prueba.
## 5-nov: tras el check conjunto (HECHO Y CHECADO por Samuel el 5-nov: «el CRM quedó listo»; migración 41 aplicada)
- Check conjunto: 7b y 14 aprobados salvo lo de abajo. Migraciones y llaves (Resend, Stripe, Anthropic) confirmadas por Samuel; regla tres/dos/contado CONFIRMADA; créditos de Wyrd ya no se compran (pendiente cerrado).
- Hecho: «Plan de pautas» → «Plan de Ads»; botones del plan con estilo; nota de Ads numérica = «$N de inversión»; Finanzas del mes resta «Pagos al equipo» ya pagados; vendedor sin tarjeta «Solicitado»; comisión 10% (sin IVA) automática por pago pagado (`20240141_crm_seller_commission.sql`, APLICAR; no toca pagos ya pagados); calendario propio Nebu (`ui/DatePicker`) en el CRM (quedan nativos Métricas y Ajustes).
- SIGUE (acordado): archivos por nebustudio.app sin `supabase.co` (opción A: pasar por el servidor); correos con búho blanco (propuesta e invitación); después del check: Bloque 3 Forge (formulario) y Google Calendar/Meet + «solicitar junta».
- CRM CERRADO. Pendiente menor: mensaje claro cuando «Registrar pago recibido» da NO_CLIENT (Samuel decide). Antes de abrir a gente real: `ENFORCE_TEAM_DOMAIN = true` y CRM+Wyrd en estado 0.
- **Archivos por nebustudio.app + correos con búho (2026-11-05, HECHO, CHECADO por Samuel 5-nov; sin migración; tocó `server.js` con UNA ruta `GET /api/file/:bucket/*`, `server/fileProxy.js`):** los enlaces de comprobantes, archivos del cliente, transcripts e imágenes de contenido ya no muestran `supabase.co` (el token de Supabase sigue autorizando; sólo se trae por nuestro servidor; HTML/SVG se descargan, no se ejecutan). Los correos de propuesta e invitación llevan el búho blanco (`/logo.png`). Aviso claro si «Anotar pago» falla por falta de cliente. Siguen con `supabase.co`: login con Google, avatares (SettingsPage) y subidas (no se ven). `wyrdDialog.test` intermitente (falla también sin estos cambios).
- **Corregir errores, bloque 1 de 4 (2026-11-05, HECHO, CHECADO por Samuel 5-nov; sin migración):** Leads: Editar y Borrar (dueño; el admin también en el Pool; un lead con deal no se borra). Deals: «Editar datos» (nombre, deadline, alcance) en deals abiertos; «Borrar deal» sólo en Propuesta; el precio sigue saliendo de la propuesta. Reglas acordadas: lo ya pagado NO se edita ni se borra; mensajes: sólo borrar los propios; comprobante: reemplazar sólo en revisión. SIGUEN: 2 cliente (archivos/enlaces, petición de cambio, comprobante), 3 equipo (avances del dev, mensajes; renombrar «update» a «Avances»), 4 dinero (cobros pendientes, costos, pagos al equipo pendientes, registros del plan). Marketing no puede corregir un lead que dejó en el Pool (no lo lee): lo corrige el admin.
- **Corregir errores, bloque 2 de 4 — cliente (2026-11-05, HECHO, CHECADO por Samuel 5-nov; APLICAR `supabase/migrations/20240142000000_crm_client_corrections.sql`):** el cliente edita/cancela su petición de cambio mientras NO haya un avance publicado después (queda «editada»); quita sus archivos y enlaces (admin también; borra registro y archivo del bucket); quita su comprobante sólo en «En revisión» (botón «Quitar comprobante»; luego puede subir otro). Casilla propia Nebu (`ui/Checkbox`) en el CRM. SIGUEN: 3 equipo, 4 dinero.
- **Corregir errores, bloque 3 de 4 — equipo (2026-11-05, HECHO, CHECADO por Samuel 5-nov; APLICAR `supabase/migrations/20240143000000_crm_team_corrections.sql`):** avances: el autor (o el admin) edita/borra; el aviso en el chat del grupo se reescribe o queda «eliminado»; «update» pasa a «Avances para el cliente» (caja + títulos). Mensajes del chat: borrar los propios (admin cualquiera), quedan como «Mensaje eliminado»; no se editan. SIGUE: 4 dinero.
- **Corregir errores, bloque 4 de 4 — dinero (2026-11-05, HECHO, CHECADO por Samuel 5-nov; APLICAR `supabase/migrations/20240144000000_crm_money_corrections.sql`):** regla: lo ya pagado no se edita ni se borra. Cobros: Editar y Cancelar cobro (finanzas/admin) sólo pendientes y sin comprobante en revisión; cancelar borra el cobro y su pago y avisa al cliente (no se vuelve a crear solo). Costos de Finanzas y gastos del proyecto: Editar (un costo fijo cambia en todos sus meses). Pagos al equipo: Editar si no está pagado; uno pagado ya no se borra. Plan: Editar horas/sesiones/juntas. Pagos de Finanzas: uno pagado ya no muestra Editar/Borrar y la base no deja borrarlo ni cambiar su monto desde el navegador (disparador `payments_paid_lock`; el servidor sí puede). Límite: si el cliente ya abrió el pago con tarjeta con el monto viejo y paga, el webhook lo marca como monto distinto y avisa. CIERRA «corregir errores» (bloques 1-4). Pendiente: marketing no puede corregir un lead que dejó en el Pool.
- **Verificado (2026-11-05):** Samuel confirma TODO el CRM como checado (`CHECK_MANUAL.md` entero marcado [x]; entradas «sin check» de QUEUE pasadas a CHECADO). Cualquier cambio nuevo del CRM lo avisa él. Siguen pendientes: Bloque 3 Forge (formulario) y Google Calendar/Meet + «solicitar junta», cada uno con diseño en frío.
- **Bloque 3 Forge, formulario sin base (2026-11-05, HECHO, NO VERIFICADO: Samuel lo prueba cuando llegue un cliente real; APLICAR `supabase/migrations/20240145000000_forge_form_destinations.sql`):** pregunta fija «¿A dónde llega el formulario?» (correo / WhatsApp / panel) solo en formularios simples; correo y WhatsApp ya no piden base ni migración. Buzón público `POST /api/public/form/:projectId` (Resend de Wyrd, `contacto@nebustudio.com`, trampa + tope); el dueño edita su correo en Ajustes > Correo. Recetas `nebu-form-to-email`/`-whatsapp`; al publicar se agrega `VITE_WYRD_FORM_URL`. Sin etapa 2 (dominio del cliente). Pendiente: capturar el correo al crear el sitio.
