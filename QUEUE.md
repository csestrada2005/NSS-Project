# QUEUE.md — Pendientes de Wyrd Forge y Nebu Studio (al 2026-11-12)
Solo lo PENDIENTE, un renglón cada uno. El historial completo, sin tocar, vive en `QUEUE_ARCHIVE.md` (copia exacta de la cola anterior): `§` = sección, `L` = línea de ese archivo.
Para checar: Ctrl+F5 y confirmar que el `index-*.js` de la consola es nuevo (si no, el mundo es «no medible»). Una sesión por bloque; al cerrar, actualizar este archivo.

## Wyrd — carril estático (sitios importados de un zip)
- Probar V2 contra Vercel real: al activarse un dominio, quitar la dirección `.vercel.app` y guardar el dominio como `deployment_url` — §1 L121-122.
- Dominio propio sobre un `static`: sin probar (mismo camino que los generados) — §1 L121.
- Limpieza de Vercel: correr `scripts/vercelCleanup.mjs` en Render → Shell (lista; borrar exige la frase) y limpiar filas/archivos de prueba en base y `site-files` — §1 L122.
- Borrar un proyecto `static` deja sus archivos en el almacén `site-files`; si falla una importación del CRM puede quedar un proyecto vacío — §1 L127.
- Textos que no aplican a un sitio importado: «Cámbialos desde el chat» ya es cierto con B1; «Arréglalos en Seguridad» cambiado para static — §1 L122.
- Aceptar un `.html` suelto (hoy solo zip): decisión de Samuel — §1 L119.
- Panel de Ajustes para `static`: solo sirven Publicar y Dominios; Secretos, GitHub, Datos del negocio, Seguridad y Base de datos no; Analítica y Correo a medias — §1 L119.
- B1 (2026-11-12) hecho, SIN CHECAR: editar por chat texto/código de un static (`server/staticEdit.js`, bandera `STATIC_EDIT_ENABLED=1` en Render, apagada por defecto). Checks 1-11 del brief B1 pendientes de Samuel; medir segundos/tokens/créditos en el log de Render.
- Por decidir (sin tocar): `/api/chat-forge` tiene el mismo patrón que B1.1 corrigió en el retoque estático: cobro atado a la cabecera `x-forge-intent-id` y tokens de caché sin contar.
- B2 (2026-11-12) CONFIRMADO por Samuel: fotos adjuntas, favicon e imagen de compartir en un static. Pendiente aceptado: restaurar una versión deja las fotos nuevas sin uso en `site-files`.
- IA-1 + IA-2 (2026-11-12) hechos, SIN CHECAR, check conjunto: pasarela de IA (`server/siteAi.js`, Ajustes → IA) y crearla desde el chat (`server/staticEdit.js`). Aplicar migración `20240152`; Render: `STATIC_EDIT_ENABLED=1`, `SITE_AI_ENABLED=1`, `SITE_AI_ANTHROPIC_KEY`. Checks 1-11 de IA-1 y 1-11 de IA-2.
- B3 (2026-11-12) CONFIRMADO por Samuel: sonda en la vista previa, `CHECKS` del modelo y un arreglo automático (`STATIC_EDIT_CHECKS=1`; `STATIC_EDIT_MODEL` opcional).
- B3, decisión de Samuel: el botón «Deshacer» del aviso de fallo abre el historial (no restaura solo); un HTML grande del almacén (`bucket`) no lleva sonda.
- B4 (2026-11-12) hecho, SIN CHECAR: «Prueba el flujo» (`server/staticTest.js`, modo prueba de la sonda, botón Probar, «Arreglar» manual). Banderas `STATIC_TEST_ENABLED=1` + `STATIC_EDIT_CHECKS=1`; `STATIC_TEST_MODEL` opcional. Checks 1-11 del brief B4. Límite conocido: un sitio que navega con `location.href = …` (no con enlace ni `window.open`) sale de la vista previa y la prueba termina con «La página no cargó». B4.1 (mismo día): «missing» (○), sin prueba genérica, veredictos con evidencia (medición de layout; el servidor manda a «no pude comprobarlo» lo que no tenga evidencia), texto del chat en negro/blanco puro, búho narrador durante la prueba y verbos de estado de un static. Checks 1-10 del brief B4.1. B4.2: cursor visible durante la prueba (solo en la sonda). Checks 1-5 del brief B4.2.
- B5 (2026-11-14) hecho, SIN CHECAR: el editor de sitios importados trabaja con herramientas (`server/staticEdit.js`, commit `cdc1ded`, revertible solo) y, aparte, sitios de varias páginas: mapa del sitio si pasan de 120 KB, `search_files`, `create_file`, página abierta y pruebas con `page`. Modelo por defecto `claude-sonnet-5-5`. Checks 1-13 del brief B5; comparar las líneas `[static-edit]` (`tools=`, `turns=`).
- B5.1 (2026-11-14) hecho, SIN CHECAR (commits 125013d, 04a5789, 84aae40): el editor lee/cambia filas de tablas Catalogo y Privada (`read_rows`, `update_rows`, log `rows=`), el chat muestra el paso real (`doing`, progreso por `runId`, «Pensando…») y los pasos van completos con ✓. La lista plegada dice «Ver pasos (N)».
- D3b (2026-11-14) hecho, SIN CHECAR: correo de cuentas de sitios importados con el sistema de E1 (llave de envío por proyecto creada con `RESEND_API_KEY`, remitente `noreply@nebustudio.com`; sin `SITE_MAIL_*`), interruptor «Pedir confirmación de correo» separado de «cuentas», recuperar contraseña (reglas del editor + `wyrd/db.js` con `detectSessionInUrl`), y Entrar con Google vía Wyrd (`server/staticGoogle.js`, `state` firmado con clave derivada de `GOOGLE_CLIENT_SECRET`). Sin interruptor de Google (decisión de Samuel): vale para todo sitio publicado con cuentas. Con el mismo correo, Google entra a la cuenta que ya existe. A mano: agregar `<APP_URL>/api/public/site-google/callback` en Google Cloud. Sin probar con Resend/Google reales. Ajuste 2026-11-15, SIN CHECAR: Google por redirección (la ventana emergente no sirve: Google corta `window.opener`), pase en el # al volver; correo de cuentas con el diseño del correo del CRM; el editor ofrece recuperar contraseña desde el primer pedido; panel Correos reconoce sitios importados. Pendiente: pantalla previa con el nombre del sitio (Samuel decide). D3c parte 0 (2026-11-15) hecha, checada por Samuel (la contraseña vieja deja de entrar; reset=1 y luego reset=0): Google reinicia la contraseña, cierra sesiones y marca `wyrd_google_verified` en cuentas sin marca; el pase se genera DESPUÉS del reinicio (sin probar con otro correo). Partes 1 y 2 del brief D3c (Google propio del negocio, modo `own`) NO hechas: la Parte 1 espera decidir si la condición 3 basta para el enlace de cuentas. D3c partes 1 y 2 (2026-11-15) hechas, SIN CHECAR: «Usar el Google de este negocio» en Usuarios (`server/staticGoogleOwn.js`; ID y secreto pasan una vez a Supabase, no se guardan; condiciones: confirmación de correo encendida y cero usuarios con contraseña sin la marca, con «Exigirles nueva contraseña») y ruta pública `/google/mode` (off|wyrd|own, caché 60 s); el ayudante elige el camino al hacer clic. Hecho por la vía B (sin probar antes cómo une Supabase cuentas sin confirmar). Sin probar con Google real.
- D4 (2026-11-15) hecho, SIN CHECAR: administradores de un sitio importado (un solo rol «admin»). Tabla `wyrd_roles` + `wyrd_is_admin()` (SQL del servidor), `admin_access` none/read/manage por tabla, `wyrdAuth.isAdmin()`, columna «Administrador» en Usuarios y nivel por tabla en Tablas. Sin bandera ni migración; hay que «Reconectar el sitio» para recibir el ayudante nuevo.
- Vista previa de sitios importados: menú de páginas en la barra (`/api/projects/:id/static-pages`), SIN CHECAR. Pendiente aceptado: sin la sonda (`STATIC_EDIT_CHECKS=1`) el menú no se entera si navegas con un enlace dentro del sitio.
- D4: contraseña de administradores en Usuarios (para entrar al panel del sitio con una cuenta que nació con Google) y barra de páginas estirada, SIN CHECAR. Prueba floja ajena: `staticEditProgress.test.js` («el progreso es solo del dueño…», vida de 30 ms) falla a veces con la máquina cargada.
- G (2026-11-15) hecho, SIN CHECAR: servicios de Google del dueño en sitios importados (formularios, agenda, archivos, avisos). Un `static` SIN grupo del CRM usa el Google de su dueño en Wyrd (`siteGoogleCandidates` en `server.js`); el editor recibe el bloque «Servicios del sitio» (`server/staticServices.js`) con el estado real. Sin bandera ni migración. Checks 1-10 del brief G pendientes. Sin prueba automática: `siteGoogleCandidates` (vive en `server.js`).
- Ajustes de G tras el check 3 (2026-11-15), SIN CHECAR: Google de un `static` también del dueño si el grupo no tiene a nadie conectado; Ajustes → Correo muestra el correo de Google por defecto (editable); proceso real en el chat (pasos del servidor, sin eco del pedido); Usuarios en una sola tarjeta; menú de páginas crema en claro; mouse de «prueba» negro. Si el check 3 sigue diciendo «Configura a qué correo…», buscar en el log de Render `[site-google] project=… why=` (no_candidates / not_connected / ok).
- G, cierre (2026-11-15): check 3 CONFIRMADO (el formulario llega; el destino es el correo de la cuenta de Google conectada, se guarda solo). Una cuenta de Google con correo @outlook no tiene Gmail: el envío cae al respaldo (remitente de Wyrd) y la confirmación de una cita no sale; aceptado, los clientes usan @gmail o dominio propio de Google. Pendiente opcional: no intentar Gmail si ya se sabe que falla.
- D4 pendiente: la prueba real con 3 actores se hizo en Postgres local (PGlite); la API de tablas y rpc de un Supabase de prueba quedan para los checks 1-10 de Samuel en Render.
- IA-3 (2026-11-17) hecho, SIN CHECAR en Render: funciones de IA que leen tablas del sitio con el permiso de quien llama (`requires` + `data`; `server/siteAi.js`, `wyrdAi.call` en `wyrd/db.js`, Ajustes → IA). **Aplicar migración `20240154` ANTES de desplegar** (sin ella las funciones dejan de responder). Sitios ya publicados necesitan «Reconectar el sitio» para tener `wyrdAi`. Checks 1-9 del brief IA-3. Pendiente aceptado: tablas creadas en el mismo mensaje del chat no valen para `data` hasta el siguiente.
- A5 (2026-11-17) hecho, SIN CHECAR en Render, 5 commits: .md no se publica ni va en la copia del cliente; la librería de la base siempre es la de Wyrd (conectar, estado, publicar) y vendor/supabase.js o wyrd/ del zip se descartan con aviso; un editable de +400 KB ya no bloquea al resto; .xml y .webmanifest entran como texto (NO editables por chat: sumarlos movería el tope de 120 KB); carpeta raíz tolerante a README.md/.txt/LICENSE sueltos. Checks 1-5 del brief A5. Sin migración.
- IA-2, aceptado: «Deshacer» devuelve los archivos pero no las funciones de IA (el mensaje de restauración lo avisa si el proyecto tiene funciones).
- IA-1, riesgo abierto: `clientIp` toma el ÚLTIMO valor de `x-forwarded-for`; si Render tiene Cloudflare delante, eso es la IP del proxy y el tope por IP (20/h) lo compartirían todos los visitantes. Medir en el check 7; el tope por sitio (200/h) y el diario protegen igual.
- Bloque B resto (Samuel): imagen para compartir, extraer el base64 del `index.html` suelto; sin esto no se mide «contenido actualizado» al republicar — §1 L121-123.
- Google y formularios en sitios estáticos (el servidor ya sirve, falta la pieza del sitio) y base de datos para `static` cuando haya un caso real — §1 L123.
- Copia congelada «para el cliente» (`kind='client'`) y vista previa del panel del cliente con el mismo mecanismo de subdominio — §1 L123, L125.
- A4 (zip obligatorio con la bandera encendida) sin check en vivo, por decisión de Samuel — §1 L119.

## Wyrd — proyectos generados
- Cobro, bloqueante para lanzar: contar caché, cobrar el brief con la generación, comprar créditos, tope global de reparaciones — §4 L575-579, §0 L106.
- Roles fase 2 sin medir (cambiar el estado de una reserva) y relevo/`fixLead` en admin: esperan una generación completa — §0 L78-81.
- 404 del hosting en rutas directas: Plan B sin verificar en vivo; panel, login por rol y «Acceso» sin ver en vivo — §1 L171-179.
- Kit del panel de admin: login único `/login`, cerrar sesión y navegación propia — §1 L299-303.
- `create_clients already exists`: causa sin verificar (guardar el SQL antes de Aplicar si vuelve) — §1 L394-398, §5 L627-631.
- Mensaje final en viñetas con tarjeta de scroll; aviso «productos de ejemplo» sin productos — §1 L399-407.
- Chat: tarjeta que tiembla tras aplicar una migración; «arréglalo» no razona; envío doble al pulsar sugerencia — §5 L608-611, L641-643.
- Valores que vienen de la base (opciones leídas de una tabla) no se comparan con el formulario — §5 L621-623.
- Bloque de tiempo (Raw Paw tardó 54 min): pasos en paralelo, reparaciones puntuales, plan sin 15 recetas por archivo — §4 L563-564.
- Página de producto (una URL por producto) y paso VISUAL (acomodo, contrastes, miniaturas, fotos que no corresponden) — §4 L565-574.
- C (compilar todo `src/` y páginas huérfanas), F (almacenamiento en memoria solo en vista previa), E (contrato de a un archivo) — §4 L560-562.
- Con diseño pendiente: Actualizar kit, principios de Refero, Logo, retomar generación si se cierra la pestaña, kit de cuentas, variantes — §4 L600-604.
- Pendientes de 6D: errata «riegas», Proxima/Helvetica por lectura IA, «No sé aún», `lineX`, vía simple sin revisor, índices duplicados en `forge_files`, Inter/Figtree — §Hecho L817, L835.
- Hallazgos de la agenda (2)-(5) y (10): hero negro, línea 1-2-3, pie de Unsplash, modal sin productos, `[Portada] desajuste` — L877, L880, L884.
- Miniaturas de propuestas no fieles (opción B: compilar la portada real); medir tokens en la próxima generación; `hand-color`/`fact-block` sin arreglo automático — §1 L97.
- Esperan check: pregunta «¿fotos de Unsplash?», `VITE_WYRD_*` en la vista previa, y B agenda / CRM-paneles / C privacidad del 9-nov — §1 L873-885.
- Unsplash para Victor (proyecto de prueba), mapeo de paleta en vivo, D2 pasivo, Seguridad «Ignorar» I1–I4 aplazados — §2 L534-539.
- Calidad de la IA: plan de evaluación (3D con animaciones), patrones, lo pedido ya existe, textos de tablas, revisor de migraciones del lote, huecos de tipos — §6 L656-671.
- Ideas sin diseño: dictado, «¿archivos relevantes?», correos con marca e invitación, prompt refiner, licencias del catálogo, agentes de revisión — §7 L673-685.
- Seguridad: Deep scan (S4) con IA; políticas duplicadas en `profiles` (DDL destructivo, frase tecleada) — §8 L687-690.
- Al ser público: dominios por Vercel (conectar propio, comprar, quitar código de Cloudflare), quitar «Próximamente», cumplimiento legal — §9 L692-699; dominios `.mx`, renovación y cuenta Cloudflare — §1 L153-154.
- Aparcado/sin confirmar: rotar `ADMIN_BOOTSTRAP_SECRET`, `/api/admin/bootstrap-db` «TEMPORAL», `graphify-out/`, `InspectorPanel` sin uso, `wyrdDialog.test` intermitente — §10 L701-709.
- Notas varias: búho, formularios (ejemplos grises, WhatsApp), tutorial, «[ SCROLL ]», Architect sin streaming, contar proyectos por dirección, Vertigo, paletas — §5 L625-654.

## CRM (Nebu Studio)
- Antes de abrir a gente real: `ENFORCE_TEAM_DOMAIN = true` y CRM + Wyrd en estado 0 — L50, L852.
- Resend del CRM: `CRM_RESEND_API_KEY` en Render y verificar `nebustudio.com` — L32.
- Webhook viejo de Wyrd eliminado: decidir si se apagan o se rehacen los pagos de paquetes de créditos y del anticipo del 50% sobre el webhook del CRM — L48.
- «Redactar con IA» (Deals B) sin probar contra la IA real (403 desde la máquina de Samuel; probar en Render) — L63.
- Un proyecto suelto del admin puede elegir un cliente que ya tiene otro proyecto; marketing no corrige un lead que dejó en el Pool — L57, L857.
- Videos por rol (sustituyen las instrucciones por rol, ya quitadas) — L37.
- Archivos y enlaces aún con `supabase.co`: login con Google, avatares y subidas — L853.
- Pantalla negra «Cuenta en configuración»: espera check — L865.

## Conectores (Google, formularios, GitHub)
- Aplicar y confirmar migraciones 20240145 a 20240149 (formularios, conexiones Google, juntas, conectores por grupo, hojas) — L859, L864, L866, L867, L869.
- Esperan check conjunto: bloque 1 (pestaña Conectores), bloque 2 (Juntas), bloque 3 (Google del cliente) — L864-867.
- Bloques 4 y 4b sin verificar: el sitio usa el Google de su dueño (Gmail + hoja, agenda, `/upload`, `/availability`) — L869-871.
- «A»: check de Google aplazado (Samuel avisa), proyecto de prueba «agenda de llamadas» y video — L866, L879, L884.
- Verificación de permisos de Google (Calendar, Sheets, Drive, Gmail): formulario y videos; hoy modo prueba (100 usuarios); luego quitar el respaldo por `supabase.co` — L845, L861, L864.
- Bloque 5: GitHub OAuth (hoy token pegado en el navegador; cada dev conecta el suyo con correo @nebustudio.com) — L860-862.
- Formulario sin base: sin verificar hasta un cliente real; falta capturar el correo al crear el sitio y la etapa 2 (dominio del cliente) — L859.
