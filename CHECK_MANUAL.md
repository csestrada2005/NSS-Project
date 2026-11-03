# Check manual conjunto — Nebu Studio (CRM) + Wyrd

Cómo usarlo: ve en orden. En cada paso anota **OK / FALLÓ / RARO** y, si no es OK, una frase de lo que viste (sin pegar consolas completas). Si algo sale inesperado: PARAMOS y me lo traes, no se arregla en caliente.
Haz el check con la pestaña recargada (Ctrl+F5) después del último deploy. Tiempo estimado: 1 h 30 min a 2 h.

**Secciones 1 a 5 (entrada, estructura del admin, Roles, Resumen, memoria de pantallas, Ventas): ✓ YA CHECADAS y funcionaron (2026-11-03).** El flujo nuevo «Crear en Forge» no las toca, así que no se repiten. Si algo de ahí se ve raro durante este recorrido, anótalo igual.

## 0. Antes de empezar (10 min)
- [ ] 0.1 Render muestra el deploy más reciente como «Live» (commit `186cd15` o posterior) y `/api/health` responde con el mismo commit que `git log -1`.
- [ ] 0.2 Migraciones corridas en el Supabase principal, en este orden: `20240131_crm_charges` (si no, el paso 9 fallará), `20240132_crm_group_brief`, `20240133_crm_create_forge_project`, `20240134_crm_dev_no_loose_projects` y `20240135_crm_project_group`. Si falta la 34 o la 35, el paso 6b falla.
- [ ] 0.3 En Render existen `CRM_STRIPE_SECRET_KEY`, `CRM_STRIPE_WEBHOOK_SECRET` y `APP_URL` = `https://estrada-cuatre-project.onrender.com` (sin diagonal al final). Llaves de **prueba**.
- [ ] 0.4 Cuentas a la mano: admin, dev, **un segundo dev** (para el paso 6b.12), vendedor, marketing, diseñadora, finanzas y un cliente invitado. Dos navegadores (o uno normal y uno incógnito).

## 6. Proyectos, Mis proyectos, Pagos (15 min)
- [ ] 6.1 Proyectos: lista y detalle. Textos en español (el texto de «sin proyectos» y «Abrir Wyrd Forge» ya deben salir en español, y el botón con estilo).
- [ ] 6.2 Pagos → «Agregar Pago»: abre la ventana; revisa sus listas desplegables (estilo) y el botón Guardar.
- [ ] 6.3 Como dev: «Mis proyectos» muestra solo los suyos.

## 6b. «Crear en Forge» — el flujo nuevo, de punta a punta (30 min)
**Preparación:** con la cuenta de vendedor, crea un deal de prueba con contacto (con compañía), alcance, plazos y fecha límite, y con valor y mensualidad (para comprobar que NO se filtran). Gánalo. Como admin, añade al dev al grupo del proyecto. Como admin entra a **«Clientes»** (menú nuevo): el deal ganado aparece «Sin cliente» con el correo del contacto sugerido → «Invitar cliente» → «Enviar invitación»; la fila pasa a «Panel del cliente: [correo]» y el cliente recibe su correo y entra. (Si el correo no llega, «Reenviar acceso».) Como cliente, sube a su panel un PNG y un enlace.
- [ ] 6b.0 **«Clientes»** (solo admin; dev, vendedor y cliente no lo ven ni abren `/clients`): lista los deals ganados; invitar liga al cliente a ESE deal; ya no sale «No hay proyectos sin cliente»; en «Equipo» ya no está el botón «Invitar cliente». Un deal que NO está ganado no aparece.

- [ ] 6b.1 Dev → «Mis proyectos»: la tarjeta dice **«Por iniciar»** y muestra compañía, alcance, plazos y fecha límite. **NO** aparece el valor del deal ni la mensualidad. Hay un botón **«Crear en Forge»**.
- [ ] 6b.2 Admin → Finanzas → Proyectos: ese proyecto dice **«Por iniciar: aún no hay proyecto en Wyrd, los créditos salen en 0»**.
- [ ] 6b.3 Dev aprieta «Crear en Forge»: se abre Wyrd con «Nuevo proyecto» ya lleno: **nombre = compañía** (editable) y el **PNG del cliente adjunto** como material. El **enlace NO** se adjunta.
- [ ] 6b.4 El dev solo escribe la idea y crea: entra al editor sin preguntas extra.
- [ ] 6b.5 Dev vuelve a «Mis proyectos»: la tarjeta dice **«En Forge»** y el botón es **«Abrir proyecto»**, que abre el mismo proyecto. Copia la dirección `…/forge?crmGroup=…` de antes y pégala: abre el proyecto ya creado y **no crea otro**.
- [ ] 6b.6 Admin → Créditos: el proyecto aparece con **15 USD otorgados al dev (45 créditos en pantalla)**, sin ninguna petición pendiente. El dev genera algo en el editor y el saldo baja.
- [ ] 6b.7 Admin → Finanzas → Proyectos: el proyecto ya aparece **ligado sin que nadie lo ligara** y cuenta los créditos usados.
- [ ] 6b.8 Dev en Wyrd (`/forge`): **no** hay «Nuevo proyecto» (ni arriba ni en la pantalla vacía) y **no** aparece «Te queda 1 construcción gratis». Con un dev nuevo sin proyectos sale: «Aún no tienes proyectos. El admin te agrega cuando se gana un deal.»
- [ ] 6b.9 Dentro de ese proyecto, «Publicar para el cliente» **no pregunta a qué cliente**: dice «Este proyecto está ligado a: [compañía]». Publicar → mensaje de éxito.
- [ ] 6b.10 Como cliente: el panel muestra lo publicado en 6b.9 (cruza con el paso 7.2).
- [ ] 6b.11 Admin → Créditos: quita todos los créditos de ese proyecto al dev. El dev intenta generar: se bloquea con el mensaje «Este proyecto no tiene créditos para ti — pídeselos al admin» y puede «Pedir más». Devuelve los créditos al terminar.
- [ ] 6b.12 **Dev ajeno:** el segundo dev (que NO está en ese grupo) pega la dirección `…/forge?crmGroup=…`: sale el aviso «No tienes acceso a ese proyecto de cliente» y no se abre nada.
- [ ] 6b.13 **Admin:** en Wyrd sigue viendo «Nuevo proyecto» y su insignia de ilimitado. Crea un proyecto libre: funciona. En su «Publicar para el cliente» **sí** pregunta a qué cliente (es un proyecto suelto).
- [ ] 6b.14 Un usuario de Wyrd sin rol del CRM (si tienes uno): ve «Nuevo proyecto» y su «1 construcción gratis» como siempre.

**Mundos de fallo (si ves esto, PARAMOS):**
- «Crear» responde «No se pudo crear el proyecto» → puede faltar una migración (33 o 34) o la tabla `forge_projects` exige una columna que la función no llena. Tráeme el texto exacto.
- Sale «Este cliente ya tiene un proyecto en Wyrd» en un cliente nuevo → algo ya lo había ligado (Finanzas o una publicación vieja).
- El dev ve montos en la tarjeta → falla grave de permisos.
- «Publicar para el cliente» vuelve a preguntar el cliente en un proyecto nacido de la tarjeta → falta la migración 35.

## 7. Panel del cliente (10 min) — cuenta cliente
- [ ] 7.1 «Mi proyecto» abre el portal; ve el desarrollo en modo solo-lectura (no edita).
- [ ] 7.2 Solo ve lo que el dev publicó con «Publicar para el cliente».
- [ ] 7.3 No ve Equipo, Roles, Leads, Tareas, Aprobaciones.

## 8. Equipo: Tareas, Grupos, Oficina virtual, Equipo, Roles (15 min)
- [ ] 8.1 Tareas: crear, completar. Grupos: mandar un mensaje (llega a otro usuario).
- [ ] 8.1b Grupos con muchos miembros: el encabezado dice «Gente activa N» y **no parpadea** (déjalo abierto 30 s). «Miembros (n)» abre la lista con un punto verde en los conectados; el admin ve ahí «Agregar persona» y su lista desplegable no vibra. En Network, abrir un chat NO dispara peticiones sin parar.
- [ ] 8.2 Oficina virtual: aparecen quién está y dónde; tras unos minutos suben las horas.
- [ ] 8.3 Equipo y Roles (admin): lista de personas y cambio de rol.
- [ ] 8.4 Marketing/Diseñadora: solo ven «Contenido» (crear, EDITAR, borrar un contenido).

## 9. Dinero: Finanzas, Créditos, Cobros con Stripe (25 min)
- [ ] 9.1 Finanzas (admin y finanzas): costos mensuales fijos y variables, costos por proyecto, ganancias, rentabilidad por proyecto.
- [ ] 9.2 Créditos (admin): pestaña por proyecto, asignar créditos a mano (un proyecto sin créditos NO genera, con mensaje claro). Los proyectos nacidos de «Crear en Forge» ya traen sus 15 USD (se vio en 6b.6).
- [ ] 9.3 Cobro desde Finanzas: crea un cobro (mensualidad o pago único, en pesos).
- [ ] 9.4 Como cliente: botón «Pagar» → Stripe de prueba con la tarjeta 4242 4242 4242 4242 → vuelve al sitio.
- [ ] 9.5 El cobro queda «Pagado» y el pago correspondiente se actualiza. Pagar dos veces no duplica.
- [ ] 9.6 Un pago rechazado (tarjeta de prueba de fallo) queda como fallido, sin romper nada.

## 10. Analista (admin) (5 min)
- [ ] 10.1 `/analyst`: «Correr» genera un reporte; el sexto intento del día dice que ya no hay corridas (máx. 5).
- [ ] 10.2 Marcar «Atendido» funciona; el historial se conserva.

## 11. Transcripts y archivos (5 min)
- [ ] 11.1 Subir una transcripción a un proyecto y verla; el cliente NO ve archivos privados.

## 12. Forge / Wyrd (20 min)
- [ ] 12.1 «Forge» en el menú abre directo el panel de Wyrd (ya no hay página intermedia ni Novy). `/ai-studio` redirige a `/forge`.
- [ ] 12.2 Como **admin**, crear un proyecto libre con un prompt corto (el dev ya no puede, se vio en 6b.8); el búho 3D en claro (negro) y en oscuro (armadura roja).
- [ ] 12.3 Botones, ventanas y chat de Wyrd con el estilo nuevo (borde grueso, sombra dura; oscuro: negro/rojo con texto blanco).
- [ ] 12.4 Compara el archivo `index-*.js` de la generación contra el de Publicar (misma versión).
- [ ] 12.5 Publicar y abrir el sitio resultante.

## 13. Tema y estilo en todo el sitio (15 min)
- [ ] 13.1 Recorre 8 pantallas en CLARO y 8 en OSCURO: botones, campos, tarjetas, listas desplegables, ventanas.
- [ ] 13.2 «Guardar» y «Borrar» se distinguen en oscuro (sabemos que se parecen; dime si molesta).
- [ ] 13.3 Anota todo botón que se vea «viejo» (sin borde grueso/sombra) y en qué pantalla está.
- [ ] 13.4 Anota todo texto en inglés estando en español.

## Al terminar
Pásame tu lista (OK/FALLÓ/RARO por número). Yo comparo contra los mundos pre-registrados, y si algo falla paramos y decides tú el arreglo.
Después del check y antes del lanzamiento: CRM y Wyrd se ponen en estado 0 (todo lo de prueba se borra), decisión de Samuel del 2026-11-03.
