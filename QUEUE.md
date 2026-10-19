# QUEUE.md — Cola de Wyrd Forge

Lo que falta por hacer, en palabras simples. Claude la lee al empezar cada sesión y la actualiza al cerrar.
Regla: las sesiones existen para ACHICAR esta cola. Un hallazgo nuevo se mete en una sección que ya exista
siempre que se pueda.

- Versión corta desde el 2026-10-08. La versión larga, con todo el historial y la evidencia de cada bloque,
  sigue en git: `git show c1c83b3:QUEUE.md`.
- Último estado conocido: `main` desplegado en Render (2026-10-18, K5 encima de `0996bfe`). Revisar con `git log` antes de confiar
  en un hash de este archivo.
- Herramientas del agente (2026-10-18): CodeGraph indexado (`.codegraph/`, local, no se sube), MCP de Caveman registrado,
  plugin Ponytail instalado (scope user). `scripts/setup-agent-tools.sh` reinstala ambos en máquinas nuevas. Mapa de Ponytail
  apagado (`PONYTAIL_MAP=0` en `.claude/settings.json`): el mapa del proyecto es sólo el de graphify.

---

## 1. AHORA

**SESIÓN 2026-10-18 — K3c chequeado, K3d y H en main sin check.** (Antes, 2026-10-16 tarde:) Hecho y en main (sin check en vivo salvo lo dicho):
- Bloque A (reintentos), en este orden: `cbbf8b1`+`8e69b6b` carril viejo (runHeavyLane) BORRADO — plan ilegible →
  un reintento con el motivo; si no, mensaje sin construir (`[PLAN_UNREADABLE:recovered|failed]`,
  `[ARCHITECT_UNAVAILABLE:…]`). Revertir = `git revert 8e69b6b cbbf8b1` (el 1.º commit salió sin el resto por un
  `git add` fallido). `9281420` forgeRetry.ts compartido (Implementer + Architect; Verifier todavía NO): 429/500/502–504/
  520–524/529 y red; cortacircuito por llamadas con /api/health y /api/health/ai (una comprobación compartida 5 s).
  `bc22db3` comprobación sana tras 3 fallos → un último intento. `a56402f` primera generación: todo fallo deja mensaje;
  "Reintentar" / "Empezar de nuevo" con toma atómica (pending_generation `reintento_disponible`). `4aff384` K1: brief
  con forgeRetry, ilegible → un reintento, si no se detiene (R-A/R-B borrados), `[BRIEF_FAILED:…:recovered|stopped]`.
- Check Pan de Casa `7aee7aa7` (borrado): K1 ✓, A sin 5xx (no medible), C1 saldo 50 → 47.6 (falta ver la fila spend).
  site.ts con calle/teléfono/correo/horario INVENTADOS y redes + WhatsApp `wa.me/523312345678` añadidos por la IA.
- **AHORA: K2 (datos reales o pendientes)** — diseño aprobado por Samuel: `src/data/site.json` sólo lo escribe Wyrd
  (site.ts y SiteFact.tsx se regeneran de él; pasos del plan sobre ellos se descartan); `<SiteFact field>` muestra el dato
  real con su enlace o `[Tu teléfono]` SIN enlace (idioma del sitio); "No aplica" por campo (K3, formulario); el mapa
  depende de la dirección real; candado sin IA (dato sólo si está en el pedido); nombre = nombre del proyecto salvo
  que el pedido traiga otro; nombre genérico ("Prueba 3", "Mi sitio") → pendiente; eslogan sí lo genera la IA (reglas
  anti-frase genérica); lint: patrón ESPECÍFICO de pendiente (`[Tu …]`/`[Your …]`, no cualquier corchete), valores
  falsos (555, example.com, 1234 5678), tel:/mailto:/wa.me a mano. Placeholders para lo que todo negocio tiene
  (teléfono, correo, dirección, horario, redes, WhatsApp, logo); sección omitida para lo opcional. Logo L1: sin logo
  el menú muestra el nombre en texto (cuenta como pendiente, sin `[Tu logo]` visible).
  También en K2: "Contacto" por defecto = SiteFact (teléfono, WhatsApp, correo), SIN formulario ni base salvo que se
  pida formulario; revisar qué otras reglas crean infraestructura no pedida (auth, pagos, almacenamiento). MonoLabel: los
  corchetes los pone sólo el componente (hoy sale `[ [ SCROLL ↓ ] ]`) y el lint marca corchetes dentro de su texto.
- **Candado de infraestructura — HECHO (2026-10-16, sin check):** el clasificador cita la frase EXACTA del pedido por cada
  infraestructura (data/auth/payments/files/ai/email) y infraLock.js verifica la cita (o que el proyecto ya la tenga);
  sin cita: recetas de infra fuera (`[Infra] sin pedirlo: quitado …`) y sin lógica de servidor; cinturón de servidor con
  frases (ya no "roles", "permiso", "dar de baja"); plan con migración/función no pedida → un reintento; si insiste, NO
  se crea la base y se pregunta ("¿La creo?", `[INFRA_UNREQUESTED:…]`); sugerencia útil no pedida sólo en la primera
  generación ("¿Quieres que tus clientes puedan …? Eso agrega una base de datos"); regla 9 condicional y políticas con
  has_role()/cliente_de() sin definir se quitan; acción sin infraestructura ("Reservar") → contacto con SiteFact.
- **K3 — en main, ESPERA CHECK MANUAL (2026-10-17):** Ajustes → pestaña "Datos del negocio" (sin IA: pendientes
  primero, "No aplica" en todo menos el nombre, aviso si TODO el contacto queda "No aplica", "Es el mismo que mi
  teléfono", "Mismo horario de lunes a viernes", logo: subir ahí mismo con el botón de Archivos o elegir imagen).
  Publicar avisa con pendientes (Llenarlos / Publicar de todas formas) o, en sitios viejos, con valores de ejemplo
  (Publicar de todas formas / Cancelar); sólo avisa. Primera generación: tarjeta "Además, tu sitio tiene N datos
  pendientes… [Llenar datos]" debajo de la migración si la hay (cuenta los pendientes de HOY). Chat: el clasificador
  PROPONE `facts`; el candado los verifica contra ESE mensaje (no contra todos los mensajes del proyecto, como decía
  esta cola: la corrección "no, es 222 765 4321" trae el número en el mismo mensaje); Wyrd escribe site.json y la
  respuesta dice qué y dónde ("Guardé tu teléfono: …") con Deshacer (no pisa lo cambiado después). Sólo datos →
  sin generación. De paso: el candado de horario acepta "de 9 a 6" y ya no guarda días que el mensaje no nombra.
  Ajustes de Samuel (mismo bloque, antes del check): hora sin días → se guarda la hora y "qué días abres" queda
  pendiente (`[Qué días abres] 9:00–18:00`, aviso de Publicar, formulario con las horas puestas y los días cerrados;
  sin ningún día abierto NO se guarda "cerrado todos los días": sigue pendiente); confirmación explícita ("9:00 a
  18:00"); "también es mi WhatsApp" copia el teléfono YA guardado (sólo teléfono ↔ WhatsApp; el mensaje nombra el
  campo, dice "también/mismo/igual…" y no trae otro número); enlace de WhatsApp con código de país tomado de la
  dirección, armado al generar site.ts (`siteLinks.whatsapp`), el número se muestra como se escribió; sin país (ni
  "+código") el botón queda pendiente ("Falta tu país para el enlace de WhatsApp").
  "País" es pendiente con nombre propio (aviso de Publicar: "pendientes: …, país, …" + "Sin tu país, los botones de
  WhatsApp no tienen enlace"; formulario: campo País en la sección WhatsApp); país escrito pero no reconocido →
  pendiente "código de país de tu WhatsApp" (+código).
  Mundos K3-1 … K3-8c y STOP en la conversación del 2026-10-17.
  **Check K3 (aa560f0c, 2026-10-17): STOP ×2.** (1) 4 de 6 mensajes de sólo datos generaron (Haiku dijo "no es sólo
  datos"); no ensuciaron datos (ContactSection sin literales). (2) "No aplica" en Dirección dejó la etiqueta
  "Dirección" vacía y "— entrega local y pedidos especiales" colgando (la IA no usó siteFactApplies). Auditoría del ZIP:
  negocio de ficción — entregas, pedidos especiales, "respondemos en minutos", "sin conservadores", "18 horas", historia
  familiar y 4 panes inventados. Lo demás de K3 coincidió.
- **K3b — en main, ESPERA CHECK MANUAL (2026-10-18), diseño de Samuel en dos niveles:**
  (1) cinturón sin IA de "sólo datos" (`factsOnlyMessage`, se equivoca hacia construir); mixto: datos primero + nota
  "ALREADY saved" al Architect. (2) `<SiteFactBlock field>` envuelve la línea entera; lint `fact-block` (dato sin
  bloque) y `fact-block-loose` (texto en la línea o etiqueta hermana fuera). Lint `contact-literal` (valor de site.json
  a mano) / `invented-contact` (teléfono, correo, calle o país que no existe en site.json; ciudad/país sólo en líneas
  cortas de Footer/Contact). (3) NIVEL 1 (`src/utils/siteContent.js` CLAIMS: servicios, salud/dieta/regulación,
  cifras con su número, precios, formas de pago, garantías, premios): frases, no verbos sueltos; evidencia =
  `site.json.stated` (claves de lo que el usuario escribió, nunca su texto); lint `unrequested-claim` → reparación
  frase por frase; lo que quede, en el aviso de Publicar. CTA neutro "Escríbenos por WhatsApp". (4) NIVEL 2: catálogo
  e historia = borrador por omisión salvo contenido citado por el clasificador (`content`, cita verificada);
  franja "Borrador: revisa que sea cierto" en la vista previa por data-oid (archivo + número de <section>, nunca el
  archivo entero), "Es correcto" guarda la huella de esa sección en `site.json.confirmed` (reescritura → borrador
  otra vez); Publicar lista los borradores. Testimonios / equipo / preguntas sin contenido del usuario: se omiten
  (lint `invented-section` + arreglo sin IA que deja el componente en `return null`).
  Mundos K3b-1 … K3b-7 y STOP en la conversación del 2026-10-18.
  **Check K3b (305c013a): STOP ×3.** Datos del chat ✓ (cinturón atajó al clasificador), "No aplica" ✓, borradores ✓,
  preguntas frecuentes omitidas ✓ (pero se pagó su generación). ✗ El lint no vio "Pedir por WhatsApp", "te avisamos
  cuándo estará listo", "durante 18 horas", "al 70%" (huecos de la lista). ✗ Título del hero invisible (contraste 1:1):
  BrandPhoto forzaba `relative` y pisaba el `absolute` de la página. ✗ Publicar 422: TS2322, la IA pasó `style` a
  MonoLabel (el kit no lo aceptaba); llegó a Publicar porque TODAS las generaciones dicen [TYPECHECK_OFF].
- **K3c — en main, ESPERA CHECK MANUAL (2026-10-18):** nivel 1 con pedidos ("pedir…", "te avisamos cuándo está
  listo"; entregas respaldan pedidos), cifras generales (N horas, N %; "24 horas" sólo con "24 horas"/"24/7" dichos),
  años escritos como evidencia; BrandPhoto 1.2.0 respeta la posición; huella de borrador = texto visible (el diseño
  no deshace "Es correcto"; restaurar una versión trae sus confirmaciones, es lo correcto); el plan descarta
  preguntas / testimonios / equipo sin contenido ANTES de construir ("No agregué…"); catálogo de ejemplo máx. 4
  productos (recorte sin IA); la franja dice qué es ("Borrador · Catálogo (4 productos de ejemplo) · «…»").
  G: TODOS los kits extienden las props nativas de su elemento raíz y pasan {...rest} (style se mezcla);
  MonoLabel 1.3.0 `tone="on-veil"`; server/kitNativeProps.test.js lo comprueba con TypeScript para cada kit (un kit
  nuevo sin su uso mínimo rompe la prueba).
  **Check K3c (dd2205b3, borrado no; ZIP en nebu-referencias/pan-de-casa.zip): STOP ×2.** ✓ hero visible, sin
  preguntas/testimonios/equipo, Publicar a la primera. ✗ "borrador" impreso en cada tarjeta del catálogo (la IA puso
  `draft: true` + etiqueta; se publicaba). ✗ "Pedir pan" (label de SiteFact) y "si quieres apartar" sin evidencia.
  Además: el candado de infra aceptó "Vendemos pan de caja y conchas" como data; el catálogo contó como del usuario con
  5 productos inventados; ciudad dos veces en la dirección.
- **K3d — en main (`113812c`), ESPERA CHECK MANUAL junto con H (2026-10-18):** sin botón "Es correcto" (Samuel):
  franja "— modifícalo desde el chat"; CUALQUIER cambio de un pedido a una sección que ya era borrador (texto, diseño o
  sus datos) la confirma (`touchedDrafts`; los arreglos que pide Wyrd —tipos, seguridad— no cuentan); lint
  `draft-label` ("borrador"/"ejemplo" escrito en el sitio) y el prompt ya no lo pide; nivel 1: botón corto con verbo
  ("Pedir pan", "Reservar mesa") y "apartar" en cualquier forma; catálogo del usuario sólo si nombró CADA producto
  (`catalogNamedByUser`), si no: borrador con tope de 4 (recorte sin IA al final); candado de infra: la cita además
  debe nombrar algo de su tipo (`INFRA_CUES`, razón `no-cue` en consola); `duplicate-city` con arreglo sin IA.
  Mundos D1–D6 en la conversación del 2026-10-18.
- **H — en main (`4f0a02a`), ESPERA CHECK MANUAL (2026-10-18). REENCUADRE:** la revisión de tipos NO estaba apagada
  en silencio: se apagó a propósito el 2026-09-30 (Render 512 MB, ERR_WORKER_OUT_OF_MEMORY) y la hace Vercel al
  publicar (422 legible + "Arreglar ahora"); nunca llegó a producción. Opción A de Samuel: fuera el aviso falso "No
  pude revisar los tipos"; consola `[Tipos] se revisan al publicar (Vercel)…`; el primer error de tipos de cada
  publicación se arregla solo (un intento, cobra como un mensaje) y se vuelve a publicar ("Encontré un detalle
  técnico…"); si no basta: mensaje amable en ámbar, lista en "Ver detalles técnicos", "Arreglar ahora" a mano.
  Descartadas por ahora: B (revisar tipos en el navegador, bloque grande) y C (Render con más RAM, mensualidad).
  **Check H+K3d (8815b525, 2026-10-18): K3d NO MEDIBLE** — la generación corrió con el bundle viejo
  (`index-DGWnKQaI.js`, pestaña sin recargar); Publicar sí con el nuevo (`D7CMJchu`). H1 ✓ H2 ✓. **H3 ✗ STOP:**
  TS2322 `className` en `<SiteFactBlock>` (pieza de Wyrd); el arreglo automático y "Arreglar ahora" ×2 no podían
  arreglarlo (el Architect quita los pasos sobre SiteFact.tsx). Reproducido en local con los 53 archivos de
  forge_files (sólo lectura).
- **Publicar = vista previa — en main (`2b2711a`), ESPERA CHECK MANUAL (2026-10-18, Samuel):** SiteFact /
  SiteFactBlock aceptan atributos nativos (prueba con TypeScript real); Vercel construye con `vite build` y luego
  `tsc -b` SIN bloquear → Render: `[deploy] tipos (no bloquea) <id>: N errores · …` (métrica para decidir si los
  errores de tipos son raros o frecuentes); SiteFact.tsx al día al publicar. **Sin franjas de borrador** ni su línea
  en Publicar ni "Revisarlos": el mensaje final dice "Los productos y la historia son de ejemplo; cámbialos por los
  tuyos cuando quieras." (también en la primera generación). Lint draft-label atrapa notas "de muestra". Se quedan:
  marcadores de datos, tope de 4 productos, catálogo del usuario sólo con productos nombrados.
  **Antes del check: recargar la pestaña (Ctrl+F5) y confirmar el `index-*.js` nuevo en los logs.** Mundos D1, D3,
  D4, D6 de K3d siguen pendientes de medir en esa misma generación.
  **Check (48516d06, bundle `DJNY6gSS`, 2026-10-18):** P1 ✓ publicó a la primera · P3 ✓ · D1 ✓ · D3 ✓ · D6 ✓ ·
  catálogo de ejemplo con 4 productos ✓. Sin medir: P2 (línea `[deploy] tipos (no bloquea)` en Render), P4
  (republicar 8815b525), E1 (la línea "son de ejemplo" en el mensaje final). D4 ✗ ("Escríbenos con un día de
  anticipación y lo tenemos listo para ti"): **Samuel: así se queda** — más frases harían la generación pobre.
- **Fotos y mapa — en main (`26aa729`), ESPERA CHECK MANUAL (2026-10-18):** el brief buscó en español ("conchas
  mexicanas recién horneadas") y el hero fue "people standing near red concrete building". Ahora: imagery_keywords
  siempre en inglés y sobre el producto; búsqueda que parece español → Unsplash `lang=es` (Render lo dice en
  `[images/search] … en español`); hero = primera foto cuya descripción comparte palabra con lo buscado. Mapa:
  `<SiteFactBlock field="map">` no se pinta sin dirección real; lint `map-block` + arreglo sin IA.
- **Notas del check K3 (2026-10-17, para después):** el búho tapa el inicio del texto de la tarjeta del chat;
  ejemplos grises del formulario parecen datos ya llenos ("222 123 4567") → "Ej.: …"; tutorial: "los bordes
  punteados son datos o botones que aún no funcionan: no se ven al publicar y desaparecen al completar el dato; no es
  diseño"; WhatsApp con mensaje por defecto (`wa.me/…?text=`), decidir quién lo escribe; tarjetas de sugerencia sólo
  para errores (con el bloque de "arreglar errores"); al pulsar una sugerencia salió `[IntentClassifier] Failed to
  classify: AbortError` (posible envío doble); "también es mi WhatsApp" hecho en K3.
- **Check K4 (5f580031, 2026-10-18): STOP.** La página se cayó (`src={product.photo}` con un objeto) y la revisión visual
  dijo "0 hallazgos"; el primer pedido guardó sólo "Pan de masa madre" (se perdieron las conchas); falsa alarma
  catalog-source con una lista de pasos. Arreglado en `9950d94` (foto = dirección + photoAlt, BrandPhoto 1.3.0 acepta
  {src, alt}, kit ProductPhoto; primer pedido guarda TODOS sus productos como reales y ofrece descripciones —"sí" =
  pedido explícito—; catalog-source sólo name/nombre) y el bloque D (página caída) en el commit siguiente.
- **Check K4 (29a8e2db, 2026-10-18):** R1 ✓ (un producto nombrado = real, sin ejemplos), descripciones escritas con
  "si", página sin caerse. Problemas → arreglados en `280eeff` + `0bb3867`, ESPERAN CHECK: (1) dos preguntas en el mismo
  mensaje ("Dámelos y los lleno" + "¿descripciones?") → UNA sola pregunta abierta por mensaje, guardada como `offer`
  (no texto) con botones [Sí] [No, gracias]; "sí/no" corto (≤4 palabras) la responde sin IA; "sí" sin pregunta →
  "¿Sí a qué?"; (2) la reparación del lint tiraba las 7 si un archivo no compilaba (`POST /api/compile 400`, 0/7) →
  juicio por archivo, Render dice cuál y por qué; (3) catalog-source confundía pasos del proceso → sólo nombre + precio
  o foto; (4) cierre que celebra: "Tu sitio está listo. Cuando quieras, agrega tus datos (…) [Agregar datos]";
  (5) Deshacer quitado de todos lados (Samuel). Nivel 1 recortado (Samuel): contacto/llegar, servicios que el cliente
  solicita, dinero (+ promociones/envío gratis), salud/regulación, prueba social. Horas de proceso y temperaturas son
  creativas (fuera "N horas"; queda "abierto 24 horas"). "Pedidos" y "tiempo de respuesta" SE QUEDAN (el cliente
  final actúa con base en ellas). Mundos: M1 cierre + pregunta con 2 botones; M2 "si" → descripciones; M3 "No,
  gracias" → sin IA; M4 2º "si" → "¿Sí a qué?"; M5 lint ≠ 0/N por un archivo; M6 sin catalog-source en proceso.
  Pendiente conocido: una pregunta escrita por la IA dentro de una respuesta de chat normal no la ve la regla.
- **Check K5 (pan-de-casa.zip, 2026-10-18): K5-0 ✓ (sitio construido; Conchas con Vainilla/Chocolate; envío gratis
  guardado) · K5-1 ✗ STOP.** Mensaje final sin ninguna pregunta + 2 tarjetas (cierre y "Tu sitio está listo…"). Causa
  (código): la sugerencia de base de datos de la primera generación ocupaba "la única pregunta" y la tarjeta de reposo
  (UltimoMensajeCard) no pintaba preguntas ni botón → se perdía en silencio y tapaba carrito y descripciones; los
  pendientes eran otra tarjeta (SiteFactsCard). K5-2…K5-9 sin medir.
- **Cola de preguntas + una sola tarjeta — en main, ESPERA CHECK MANUAL (2026-10-18, diseño de Samuel):** la tarjeta
  trae TODAS las preguntas abiertas al final del texto, numeradas y sin botón; lo de base de datos sigue con su botón
  y ya no las tapa (también se ve en la primera generación). A cuál contestó lo lee Wyrd SIN IA
  (`src/utils/questionQueue.js`: "sí al carrito", "las dos", "la 1", "el carrito sí, las descripciones no", "no a
  ninguna"); "sí"/"no" suelto con 2+ abiertas → "¿A cuál?…" sin IA; un "no" que sólo contesta → sin IA; lo demás va
  al pipeline, que actúa (carrito, descripciones o las dos en una generación). El siguiente mensaje trae lo hecho + las
  que quedan; una pregunta sale al contestarse (sí o no); sin contestar, sigue en cola (`message.questions`, se
  guarda en `meta`). Primera generación = UNA tarjeta: lo hecho → pendientes → preguntas (texto completo, sin recorte
  a 3 líneas). Pruebas: server/questionQueue.test.js, src/components/chat/QuestionQueue.test.tsx,
  src/test/cartK5.e2e.test.ts.
  **Mundos pre-registrados (proyecto NUEVO, Ctrl+F5, `index-*.js` nuevo, consola abierta y guardada).** Prompt:
  «Haz el sitio de mi panadería. Vendemos conchas de vainilla y chocolate a $15 y pan de caja a $45, envío gratis en
  Puebla». Q1 UNA tarjeta, texto completo: "Proyecto generado… Tu sitio está listo. Cuando quieras, dime tus datos (…)
  o agrégalos en Datos del negocio. 1) ¿Tus clientes te hacen pedidos por WhatsApp?… 2) ¿Quieres que te escriba
  descripciones…?"; si la IA sugiere base: su pregunta con botón en la MISMA tarjeta; consola `[Preguntas] en cola:
  cart, descriptions`. Q2 "sí" → "¿A cuál? 1) el carrito 2) las descripciones…", sin generar ni cobrar. Q3 "las dos" →
  una generación; consola `[Preguntas] contestó: cart=sí, descriptions=sí` y `[Carrito] pedido por WhatsApp…`; el
  mensaje dice que escribió las descripciones; cada tarjeta con "Agregar" y selector Vainilla/Chocolate; la bolsita
  dice Envío: Gratis; sin preguntas al final; sin migración ni "¿La creo?". Después siguen K5-4 (sin WhatsApp: botón
  punteado), K5-6 (envío por chat), K5-7 (formulario), K5-8 (Publicar sin avisos del carrito), K5-9.
  Variante en un 2.º proyecto: "sí al carrito" → sólo carrito y al final "¿Quieres que te escriba descripciones…?";
  luego "cambia el color del botón a azul" → lo hace y la misma pregunta vuelve al final.
  **STOP:** 2 tarjetas; preguntas ausentes o cortadas; "sí" suelto que genera; "las dos" que hace sólo una; una
  pregunta contestada que vuelve; base de datos creada sin pulsar su botón.
- **Notas de Samuel (2026-10-18, para después):** pantalla de generación — cuando llega "Generando tu proyecto" y ya
  terminó, los recuadros rojos deben llenarse todos. Lo visual (la miniatura se ve mejor, etc.) va al paso de la cola
  donde se vuelve a checar lo visual.
- **Check cola de preguntas (496f9924, 2026-10-19, bundle `CQ4DWDXh`):** Q1 una tarjeta con pendientes + 2 preguntas ✓
  pero salió además la sugerencia de base de datos con botón ("¿Quieres que tus clientes puedan comprar en línea con
  envío?…") — Samuel creía quitadas todas las recomendaciones (decisión abierta) · Q2 ✓ · Q3 ✓ ("las dos": carrito +
  descripciones en una generación) · K5-4 ✓ · K5-6 ✓ · K5-7 ✓ (textos poco claros) · K5-8 ✓. Defecto mío: Cart.tsx usa
  clases de shadcn (`bg-background`, `bg-primary`, `border-border`) que la vista previa no conoce (estos proyectos
  usan `bg-[hsl(var(--…))]`): panel transparente, bolsita blanca, selector sin estilo. Búho posado en la tarjeta de
  abajo → arreglado (tarjeta de más arriba, 2026-10-19).
- **Arreglos tras el check (2026-10-19) — en main, ESPERA CHECK MANUAL:** (1) REENCUADRE: tailwind.config.js SÍ
  conectaba bg-primary/bg-background, pero preview y publicado usan Tailwind 4, que lo ignora. Ahora theme.css (de la
  dirección) trae `@theme inline { --color-primary: hsl(var(--primary)); … }` y los colores de shadcn = los de la
  marca (`--background: var(--brand-bg)`, `--muted-foreground: var(--brand-muted)`…): bg-primary, border-border, etc.
  funcionan en todos lados (carrito, kits, IA). Proyectos existentes: se ve en su siguiente edición con IA. (2) Aviso
  de "cambios sin guardar" sólo si la pantalla difiere de lo guardado. (3) Productos: "Precio (vacío = el mismo)" +
  explicación de tamaños o sabores; "Agregar tamaño o sabor" es botón; la sección dice que alimenta sitio y carrito.
  Con el módulo de tienda los productos pasan a la base y esta pestaña los editará allí (no deja de servir).
  Decisiones de Samuel: **1A** sin sugerencias de base de datos no pedidas (sólo "¿La creo?" cuando el pedido la
  necesita; regresan con el módulo de tienda). **Moneda** = campo propio `site.json.currency`: el símbolo que el
  usuario escribió junto a un monto ("$15", "15 pesos" → $, "4,50 €" → €); si no escribió ninguno, la del país.
  Formulario: campo Moneda. Riesgo conocido: un mensaje que menciona otra moneda junto a un monto la cambia.
  **Mundos (proyecto NUEVO, Ctrl+F5, `index-*.js` nuevo, consola guardada).** Prompt: «Haz el sitio de mi panadería.
  Vendemos conchas de vainilla y chocolate a $15 y pan de caja a $45, envío gratis en Puebla». C1 una tarjeta con
  pendientes + 2 preguntas y SIN sugerencia de base de datos ni botón. C2 precios "$15"/"$45" en el catálogo; consola
  `[Datos] moneda escrita: $`; Datos del negocio → Moneda "$". C3 "las dos" → bolsita del color de la marca con el
  número; panel opaco (fondo del sitio), líneas y total con "$"; selector con borde. C4 Productos: explicación de
  tamaños o sabores, botón "Agregar tamaño o sabor", "Precio (vacío = el mismo)". C5 envío 40 → 4 → 40 sin guardar:
  Guardar apagado y se sale de Ajustes sin aviso. C6 con 2+ tarjetas en el chat, el búho en la de más arriba.
  **STOP:** sugerencia de base de datos; precio sin símbolo; panel transparente o bolsita blanca; aviso de guardar
  sin cambios; búho en la tarjeta de abajo.
- **Check arreglos (71099f19, 2026-10-19, bundle `xeiqJIJG`): C1–C6 ✓.** C3: desplegable aún nativo (cola visual). C4:
  textos → "Precio" + "…si lo dejas vacío, cuesta lo mismo que el producto base" (hecho). Notas visuales: fotos que no
  corresponden (Pan de caja con foto de concha, Concha con chocolate líquido); créditos de Unsplash del Footer con
  contraste 2.67:1 y encimados en celular (64 hallazgos, la reparación empeoró y se descartó). Aviso de React:
  `<div>` (SiteFactBlock) dentro de `<p>` en ShippingBannerSection — HTML inválido, revisar con lo visual.
  **Búho (Samuel, pendiente):** a veces no sigue el mouse con la mirada → que siempre lo siga; y una animación pequeña
  al hacerle clic.
- **D2 — en main, ESPERA CHECK MANUAL (2026-10-19, diseño de Samuel):** la revisión ya no mide sólo la página de
  inicio: cada página de App.tsx se abre en su propia copia (arranca en esa ruta) y se mira si se cayó → `page-crash`
  con su archivo y reparación. Rutas con parámetro: un valor real del catálogo (`/producto/:slug` → la 1.ª), sin valor
  real → se salta; protegidas (ProtectedRoute/RequireAuth…, admin/panel/login/cuenta…) → se saltan; tope 5 páginas y
  30 s. Errores que no tumban la página (efectos, promesas) → consola `[Visual] error sin caída en <ruta>: …`, sin
  reparación (medir primero). Probado de punta a punta en Chrome sin ventana (compilador real + copia de medición):
  /nosotros caída → page-crash; /contacto con promesa rota → error sin caída; /producto/concha sana; /admin saltada.
  **Mundos (proyecto NUEVO, consola guardada).** Prompt: «Haz el sitio de mi panadería con páginas separadas:
  Inicio, Nosotros y Contacto. Vendemos conchas a $15 y pan de caja a $45». D2-1 consola `[Visual] páginas: medidas
  /, /nosotros, /contacto` (o los nombres que elija la IA). D2-2 si una página se cae: hallazgo con la ruta, reparación
  y, tras arreglarla, sin caída; si ninguna se cae: no medible, no es fallo. D2-3 la revisión tarda a lo más ~30 s
  más que antes. **STOP:** sin la línea de páginas en un sitio de varias páginas; una página de login/panel medida
  como caída; la revisión se alarga más de 30 s por las páginas.
- **Check D2 (20c707aa, bundle `B9sOQl07`, 2026-10-19): D2-1 ✓** (`[Visual] páginas: medidas /, /nosotros, /contacto`),
  D2-2 no medible (ninguna caída), **D2-3 ✓** (19.5 s vs 14.1 s). El primer intento corrió con el bundle viejo
  (`xeiqJIJG`): no medible. Hallazgo: tras el cambio, el chat dijo "Wyrd corrigió un permiso abierto · Reparé además un
  error preexistente en: src/theme.css" — FALSO: era la regeneración del tema (bloque de colores). Causa: el carril
  simple cuenta todo archivo extra como reparación (`orch.alsoRepaired`) y cualquier `warning` se pinta con la tarjeta
  de seguridad. Arreglo propuesto al inicio del bloque de paleta. Al volver a entrar, el hero había perdido estilos;
  Wyrd lo arregló solo al regenerar el tema (resuelto). Papachoa ya está en
  nebu-referencias como `sweet-nest-core` (referencia para la página de producto).
- **Restricción de paleta + avisos que no mienten — en main, ESPERA CHECK MANUAL (2026-10-19, diseño de Samuel, C):**
  (1) Lo que Wyrd regenera (tema, datos, carrito, kits) no es "reparación" ni "archivo cambiado"; el aviso va DENTRO de
  la tarjeta de la respuesta ("Revisión de seguridad" sólo para permisos/claves; "Aviso · Hay algo que revisar" para
  pasos fallidos, despliegue, contrato); lo informativo (archivos extra, dependencias, adjunto recortado…) va en el
  texto; fuera "Ver qué cambió". (2) Mapeo SIN IA (src/utils/paletteMap.js): grises por luminosidad (fondo claro →
  muted, medio → muted-foreground, oscuro → foreground; texto claro → background; bordes → border), invertidos en una
  dirección oscura; green/emerald/teal/lime → success, amber/yellow/orange → warning, red/rose → destructive,
  blue/indigo/violet/purple/pink/sky/cyan/fuchsia → primary; tintes como opacidad; todos los prefijos (ring, divide,
  outline, placeholder, fill, stroke, from/via/to…); white/black se quedan (text-white NO pasa a text-background: en
  una dirección oscura sería texto oscuro sobre oscuro). Corre en los arreglos sin IA de cada generación y, al
  regenerar el tema, sobre TODO el proyecto (aviso "Además, cambié los colores genéricos por los de tu marca en N
  archivos"). (3) El tema apaga la paleta (`--color-*: initial`) y define success/warning/info afinados a la marca y
  muted/border/secondary desde la marca (antes grises fijos de index.css). Probado con Tailwind 4 real: gray-100 /
  blue-600 no pintan; marca, shadcn, semánticos, white, black, transparent sí. pure-bw sigue marcando blanco/negro
  puros en la dirección que los prohíbe. (4) tailwind.config.js fuera de la plantilla; pasos de la IA sobre él se
  descartan; la memoria del proyecto detecta Tailwind por index.css/theme.css. Sin probar en vivo: el mapeo al
  regenerar el tema de un proyecto viejo (sólo pruebas unitarias).
  **Mundos (consola guardada, Ctrl+F5, bundle nuevo).** P1 (proyecto 20c707aa, pedir un cambio chico de texto):
  consola `[Tema] src/theme.css regenerado` + `[Tema] colores genéricos → marca (sin IA): N en M archivo(s)` (si
  había); UNA tarjeta "Listo. Cambié 1 archivo: X. Además, cambié los colores genéricos por los de tu marca en M
  archivos." + preguntas; NADA de "permiso abierto" ni "Reparé además … theme"; ningún elemento pierde su color.
  P2 (proyecto NUEVO, prompt de Pan de Casa): el LOAD PROJECT ya no lista tailwind.config.js; el lint no manda
  `palette-class` a reparación con IA (sin fixBatch por colores); en el ZIP, `grep -E "(bg|text|border)-(gray|blue|…)-[0-9]"`
  sin resultados. P3 (opcional, dirección oscura/cinematográfica): bandas oscuras siguen oscuras, sin bandas claras
  nuevas. **STOP:** un elemento sin color o una banda que cambia de oscuro a claro; tarjeta de seguridad sin problema
  de seguridad; respuesta tapada por el aviso; tailwind.config.js en un proyecto nuevo.
- **Check paleta + avisos (bundle `tYkgM7TD`, 2026-10-19): P1 ✓** (20c707aa: una tarjeta, "Cambié 1 archivo:
  ProductsSection" + preguntas, sin "permiso abierto"; mapeo al regenerar NO MEDIBLE: el proyecto no tenía clases
  genéricas) · **P2 ✓** (986f32a5; ZIP en nebu-referencias/bistro-feedback-bot/pan-de-casa.zip por error de carpeta:
  sin tailwind.config.js, `--color-*: initial`, muted/border/success de la marca, 0 clases genéricas) · P3 no hecho.
  El mapeo en vivo sigue sin ejercitarse con datos reales (sólo pruebas). El candado rechazó `country` propuesto desde
  "puebla" (correcto).
  **Observación abierta (Samuel): tras CADA deploy, al abrir un proyecto viejo "se pierden estilos" y se arreglan al
  editar.** Sin causa en el código (nada regenera el tema al abrir; la edición regenera theme.css). Protocolo para el
  próximo deploy: abrir un proyecto viejo SIN editar → captura + ZIP `antes`; cambio chico → captura + ZIP `despues`;
  comparar archivo por archivo.
- **Orden de Samuel (2026-10-19):** D2 → restricción de paleta (línea "BLOQUE DE TIEMPO Y CALIDAD", primer punto:
  `--color-*: initial` + mapeo sin IA de paleta → tokens ANTES de apagarla; quitar tailwind.config.js de la plantilla
  y descartar escrituras de la IA; sombras y radios ya restringidos desde 2026-10-14) → B, C, F, E.
- **PÁGINA DE PRODUCTO (después de los arreglos y ANTES del módulo de tienda; Samuel 2026-10-19):** una URL por
  producto (`/producto/concha`, ayuda al SEO): fotos, descripción si la hay, opciones como botones con su precio,
  "Agregar" al mismo carrito, "también te puede gustar"; la tarjeta del inicio lleva a ella. Condiciones de Samuel:
  sólo productos REALES (nunca de ejemplo); se ve bien con datos mínimos (nombre + precio + foto ilustrativa, sin
  descripción) sin verse vacía y sin que la IA invente descripción; la arma Wyrd con plantilla por dirección y los
  tokens del tema (como el carrito), no la IA. Referencias: nebu-referencias/_extraidos/centenario-duo-hub
  (`/joyeria/:id`, ProductDetail.tsx) y s-pi-cy (`/producto/$handle`); Papachoa: falta el ZIP.
- **VISUAL (paso de la cola donde se vuelve a checar lo visual; notas de Samuel 2026-10-19):** reglas para acomodar
  1, 2, 3, 4… productos (2 tarjetas salieron cargadas a la izquierda, sin centrar); bolsita del carrito en la barra de
  navegación, no flotando; el desplegable de variantes con el estilo del sitio (hoy el nativo del navegador); ningún
  panel/modal del sitio transparente (regla general); "[ Entrega el mismo día · Puebla ]" y otros MonoLabel con
  contraste 3.44:1; la miniatura de la vista previa.
- **K4 + "chat sin botones" (`1ac97cc`) — CHECADO por Samuel (2026-10-18): todo bien** (M1–M6 incluidos). Sólo lo de
  base de datos lleva botón; las demás preguntas van en el texto y un "sí" escrito las contesta.
- **K5 — en main, ESPERA CHECK MANUAL (2026-10-18). Carrito de pedidos por WhatsApp, SIN base de datos** (diseño de
  Samuel: 1-A, orden base → carrito → descripciones; variantes y envío en site.json; pedidos guardados y cobro en línea
  = módulo de tienda, NO K5). Pregunta en el texto (sin botón) al final de una generación con cambios, UNA vez por
  proyecto (`site.json.cart: 'offered'`), sólo con algún producto real con precio: "¿Tus clientes te hacen pedidos por
  WhatsApp? Puedo agregar un carrito…". "sí" → `cart: 'yes'` + evidencia `orders` (nivel 1) y una generación que SÓLO
  pone `<AddToCart product={p} />` en cada tarjeta (cobra como un mensaje). Wyrd escribe `src/components/Cart.tsx`
  (botón + selector de variante + bolsita que se monta sola; guarda ids, precios siempre del catálogo) y
  `src/data/checkout.ts` = el DESTINO (hoy arma el mensaje a wa.me; con el módulo cambia sólo este archivo a "Pagar").
  Los dos son de Wyrd (pasos del plan descartados, la IA no los pisa, el lint no los lee). Sin WhatsApp: vista previa
  con botón punteado + aviso; publicado, el carrito no aparece. Candado de infra: cita con WhatsApp cuya única pista es
  carrito/pedido/recibir/enviar → `[Infra] … es por WhatsApp: sin base ni cobro`. Variantes (`products[].variants`,
  precio opcional) y envío (`shipping: {cost, freeFrom}`; los dos null = "se confirma") desde el formulario o el chat
  con candado (montos tal cual, "gratis"/"se confirma" escritos). Pruebas: server/cartK5.test.js (TypeScript estricto
  y compilador del preview sobre site.ts/catalog.ts reales).
  Antes del check (Samuel): variantes y envío del PRIMER pedido se guardan (mismo camino que los productos; al
  clasificador le faltaba el ejemplo en el primer pedido) y el envío se dice con la moneda del país (`formatMoney`,
  España → €). REENCUADRE de paso: el atajo "sólo productos" de K4 cortaba un primer pedido sin palabras de construir
  ("Haz el sitio de mi panadería. Vendemos conchas…" guardaba productos y NO construía): ahora el primer pedido siempre
  construye y "sitio"/"web" cuentan como construir. Pruebas: src/test/cartK5.e2e.test.ts.
  Pendiente conocido: si sale la pregunta del carrito, la de descripciones de ese mismo mensaje no sale.
  **Mundos pre-registrados (proyecto NUEVO de Pan de Casa, consola abierta, Ctrl+F5 y `index-*.js` nuevo):**
  K5-0 primer pedido "Haz el sitio de mi panadería. Vendemos conchas de vainilla y chocolate a $15 y pan de caja a $45,
  envío gratis en Puebla" → se CONSTRUYE el sitio; Datos del negocio muestra Conchas con Vainilla/Chocolate y Envío
  0 (gratis); la bolsita (tras el "sí") dice Envío Gratis. STOP: no se construye, o variantes/envío no guardados.
  K5-1 primer pedido con precios ("conchas a $15, pan de caja a $45") → la respuesta final termina con la pregunta del
  carrito, sin botón; consola `[Carrito] pregunta hecha`. Sin precios → no hay pregunta (no es fallo). Si sale otra
  pregunta de base de datos → el carrito espera (no es fallo). K5-2 "no" → respuesta sin IA; la siguiente generación NO
  vuelve a preguntar. K5-3 (en un 2.º proyecto: el de K5-2 ya no pregunta) "sí" → genera;
  consola `[Carrito] pedido por WhatsApp: Wyrd instala…`; cada tarjeta con "Agregar"; al agregar aparece la bolsita
  (abajo a la derecha, encima del botón de WhatsApp) con total; SIN migración, SIN "¿La creo?". K5-4 sin WhatsApp: en
  la bolsita, botón "Enviar pedido por WhatsApp" punteado + "Falta tu WhatsApp (y tu país)…". Con WhatsApp y país: el
  botón abre wa.me con "Hola, quiero hacer este pedido: • 2 × Concha — $30 … Total: $…" (en la vista previa el
  navegador puede bloquear la ventana: entonces medir en el sitio publicado, no es fallo). K5-5 chat "la concha tiene
  sabor vainilla y chocolate" → "Guardé … cambié Concha" y la tarjeta muestra el selector. K5-6 chat "el envío cuesta
  $40, gratis desde $300" → "Guardé tu envío: $40, gratis desde $300"; la bolsita suma $40 abajo de $300 y dice Gratis
  desde $300. (K5-5/K5-6 pueden generar si el clasificador no los ve como sólo datos: cuesta, no es STOP.) K5-7
  formulario: "Agregar tamaño o sabor" por producto y bloque Envío; guardar cambia la vista previa sin IA. K5-8
  Publicar: ningún aviso de "Envío"/"Gratis"/"pedidos" que venga del carrito; publicado sin WhatsApp → ni "Agregar" ni
  bolsita. K5-9 tras el "sí", una línea tipo "Haz tu pedido por WhatsApp" en el sitio NO la quita el lint.
  **STOP:** se crea base o función, o sale "¿La creo?" tras el "sí"; la IA escribe su propio carrito o edita
  Cart.tsx/checkout.ts; tarjetas sin "Agregar"; la pregunta se repite tras un "no"; precio del mensaje distinto al del
  catálogo; la página se cae al agregar.
- **Bloque D — en main, ESPERA CHECK (2026-10-18):** la copia de medición guarda el aviso de error (antes lo tragaba);
  hallazgo grave `page-crash` (boundary o #root vacío) con error + cadena de componentes → archivo del sitio → reparación
  con instrucción propia. Probado en Chrome. Pendiente del bloque A–F: B, C, F, E (orden de Samuel: … → K5).
- **K4 + K4b — en main, ESPERA CHECK MANUAL (2026-10-18):** productos en site.json (sólo Wyrd los escribe);
  src/data/catalog.ts con `useCatalog()` {products, groups, categories, hiddenCount, showAll, setShowAll, formatPrice,
  loading} (hoy lee site.json; mañana la base sin tocar secciones); ejemplos de la IA SÓLO en catalog.examples.ts (máx.
  4), nunca mezclados con reales; foto ilustrativa del grupo al guardar (pendiente: "N productos sin foto propia" en el
  formulario y en Publicar); moneda por país (sin país, país pendiente); categorías; "Ver todos" desde 8; lints
  catalog-source y product-literal. Formulario "Productos" (sin IA). Chat con candado: agregar/editar/quitar/
  reordenar/foto adjunta/categoría, ambiguo → pregunta, Deshacer; "escríbeme descripciones" → IA por pedido explícito,
  nivel 1 aplica. Sólo proyectos nuevos (sin migración). Decisiones de Samuel: 1er pedido → ejemplos; foto ilustrativa
  la elige Wyrd. Siguiente: K5 (carrito de WhatsApp, en main) → inventario de paneles en nebu-referencias + verificar Mercado
  Pago/Stripe (checkout, webhooks verificados, idempotencia) → diseño del módulo de tienda (versionado como kits,
  activado por el candado de infraestructura, productos pasan a la base con una sola fuente; retira las recetas de tienda).
- **Hecho y en main (2026-10-16/17, check Pan de Casa 40f9bd3d):** flecha de scroll detectada por construcción (H1 ✓),
  velo por dirección + BrandPhoto 1.1.0 + MonoLabel 1.2.0 sin opacidad (H2 ✓, hallazgos de contraste 55 → 31), SiteFact
  variant="button" con dato pendiente: vista previa con borde punteado (ahora DENTRO del botón), publicado oculto (H4 sin
  medir). P1: theme.css conecta --primary/--primary-foreground/--ring de shadcn a la marca (todos los <Button> salían azul
  marino); en proyectos viejos el cambio se ve en su siguiente edición con IA. Sin check (Samuel: seguir con K3).
- **Bloque GALERÍA — en main (`2e3bf33`), ESPERA CHECK MANUAL junto con "reparaciones que no se tiran" (2026-10-18):**
  kit `escena/Gallery` (sólo fotos, 3+; forma por dirección `grids.gallery`: asym/rows/hard/panels; 3–4 fotos forma
  reducida; móvil tira con imán) y `escena/CardGrid` (tarjetas con texto: iguales, última fila centrada, sólo una con
  foto se ensancha; `feature` sólo con dirección que lo permite + 3–7 + foto real); lints `grid-layout` (sin IA) y
  `grid-spans`; regla visual `grid-gap` sólo en rejillas de cajas con fondo/borde/foto (probada en Chrome headless:
  bento 1 hueco, 2×2 vacía 13 %, 4-en-3 2 huecos, editorial nada); 1–2 fotos de galería → aviso en el mensaje final.
  Mundos del check: Pan de Casa (orgánica) con 4 y 5 tarjetas sin huecos; un sitio EDITORIAL sin falsas alarmas de
  grid-gap (si salta en columnas asimétricas o en una cita → STOP y estrechar la regla).
  **Check (2f3c7b2e, 2026-10-18):** todo bien salvo tarjetas desalineadas: `CardGrid columns={2} feature` no aplicaba
  y la IA fingió la destacada con `index === 0 ? 'aspect-[4/3]' : 'aspect-[3/2]'` → arreglado en `f165db3` (destacada a
  fila entera con 2/4 columnas + lint `card-uneven` + contrato). Galería no medible (el pedido no la pedía; G2/G4).
  Sin medir: G3 (sitio editorial sin falsas alarmas). Reparación en espera: la columna ya existe; Render "guardada" ×4
  sin desenlace = la pestaña se ocultó a media comprobación cada vez (consola: "la pestaña se ocultó otra vez");
  comportamiento correcto, necesita ~30 s con Wyrd a la vista. Pendiente: ver un `applied`/`not-better` real.
  Samuel (2026-10-18), hecho: indicador "Revisando tu sitio…" mientras mide; tope 3 intentos o 7 días → `expired`;
  Render `still-pending · pestaña oculta a los N s (intento n de 3)`. card-uneven en cualquier `.map` de tarjetas/fotos.
- **Reparaciones que no se tiran — en main (`99c0883`), columna creada; falta ver un desenlace real (2026-10-18):** reparación
  ya pagada sin comprobar (pestaña oculta) → 'repair' en espera, se comprueba sin IA al volver (copia invisible);
  pendientes 'review'/'repair' guardadas en `forge_projects.pending_visual_review` (toma atómica por id; sin la
  columna, en memoria como antes); juicio archivo por archivo también con la pestaña visible (se descarta sólo el
  archivo que empeoró y esa combinación se mide una vez más); Render `[visual-pending] … applied|not-better|
  code-changed|other-generation|taken-elsewhere|failed` para medir cuánto se descarta. Columna
  `forge_projects.pending_visual_review` creada por Samuel (2026-10-18).
- **Cobro (errores de medición, no de precio):** contar caché (lectura y escritura, con sus tarifas) y cobrar el
  brief como parte de la generación. **Margen 0 hoy + compra de créditos ("Próximamente"; el webhook de Stripe ya
  existe) = bloqueantes para lanzar**, bloque aparte.
- Cola nueva: `save
  274.7s` ≈ implement en Pan de Casa (al bloque de tiempo); 50–100 variantes de diseño mostrando 2 (bloque propio de
  diseño en frío, después de K2/K3, junto a Refero); detección de "construir desde cero" por `'App Name'` en el Header
  es frágil → usar hasBuiltProject; Architect sin streaming: límite 10 min por intento (con streaming: por inactividad
  ~90 s); detrás de todo esto siguen B → D → C → F → E del bloque A–F y luego el bloque de tiempo.

Próxima sesión (Samuel, 2026-10-14): UNA generación de prueba con base de datos (un sitio con formulario de
contacto + panel de cliente con citas, SIN pedir testimonios/estadísticas/galería). Cierra los checks aplazados
y los 3 bloques de Calidad de la IA del 2026-10-13. Después: **pestaña "Roles"** (sección 2), con ese proyecto
como fixture.
- (d) **Bloque 1** (`a04b74e`): en la consola, `[Implementer] patrones para supabase/functions/<contacto/reserva…>/index.ts
  → …` incluye `nebu-public-form-safe` y NO `nebu-admin-user-management`. STOP: al revés. (Si el plan no crea
  función de formulario, mundo "no medible", no fallo.)
- (e) **Bloque 2** (`5fa31f8`): en la migración, ninguna política `for update`/`for delete`/`for all` para el
  cliente/paciente (sólo las de `has_role(…'admin')`); cancelar una cita = función `security definer` llamada con
  `supabase.rpc`. STOP: política de UPDATE para el paciente.
- (f) **Bloque 3** (`322db70`): el plan no trae testimonios, estadísticas, galería, equipo, precios ni FAQ que
  no se pidieran, y ningún paso sobre package.json/vite.config/tsconfig (si la IA lo intenta, consola:
  `[Architect] pasos de configuración quitados`). STOP: una de esas secciones aparece sin pedirla.
- (g) **Búho 3D** (sin check): W1 sin tarjeta, posado al centro de la barra y un solo búho; W2 al teclear
  escucha; W3 al enviar vuela en arco a la esquina IZQUIERDA de la tarjeta Proceso, lee con el haz y sube con
  la tarjeta; W4 en los pasos aletea sobre la tarjeta y al terminar se posa; W5 Resumen: brinco ~2.5 s → habla
  → reposo; W6 Error/Seguridad: ojos X + glitch 3 s; W7 Cancelado: reposo; W8 60 s quieto: Zzz, despierta al
  teclear; W9 Ctrl+Espacio / cerrar chat / abrir Historial: se esconde. También en la pantalla de generación
  (260 px) y en "Tienes algo pendiente". STOP: detrás de las tarjetas, dos búhos, flotando con el chat cerrado,
  despegado al hacer scroll/redimensionar, chat lento al abrir, errores de WebGL en consola.
  Ajustes 2026-10-13 tras la 1.ª mirada de Samuel (sin check): M1/M2 el chat SÓLO se desvanece al abrir y
  cerrar (igual que Ctrl+Espacio, .75 s) y el búho se desvanece con él, sin volar; M3 los ojos cambian sobre su
  centro (antes "bajaban"); M4 leyendo: recuadro con renglones visible también posado y haz visible; M5
  escuchando: pupila roja; M6 éxito 2.5 s.
- (a) **Sesión que se renueva sola** (`e16847c`): una generación larga, aunque se cambie de pestaña, no
  termina en "login expired". Mundo A: ningún 401, o `sesión caducada (401): renuevo y repito` y sigue.
  STOP: `Step N failed definitively: HTTP 401` o "Session expired" en la vista previa.
- (b) **Búho "Tienes algo pendiente"** (`cd68039`): con la migración sin aplicar y el chat cerrado, el búho
  sale abajo al centro; "Abrir el chat" muestra la tarjeta; tras aplicar no vuelve.
- (c) Opcional: **corte a propósito** al crear la base (Restart en Render justo después de
  `[DB Ensure] … Supabase aceptó crear ref=…`): al volver, el panel dice "Terminando de preparar…" y queda
  Conectada con la MISMA ref, sin una segunda base en Supabase.

**Resultado del check, Fisio Norte `57d7d96a-839c-4453-b381-96e67d23b301` (2026-10-13, código en
nebu-referencias/fisio-norte; logs de consola perdidos):**
- (f) CUMPLE: Index sólo Hero/Servicios/Nosotros/Contacto, sin testimonios/estadísticas/galería.
- (d) CUMPLE por reproducción determinista (sin consola): `submit-contact` → nebu-public-form-safe sí,
  nebu-admin-user-management no.
- (e) **STOP — mundo de fallo:** la migración trae `"patients update own appointments" for update` (el paciente
  puede cambiar fecha/servicio/notas). Sin remediación en caliente. Pendiente saber si el clasificador pidió
  nebu-client-owned-rows (el enrutado sí lo daría a la migración); se ve en los logs de consola de una corrida
  nueva o en forge_intent_log.
- Defectos nuevos del mismo proyecto: `profiles.role` (columna de rol, contra la regla de user_roles); el
  formulario inserta `status` en contact_messages, que no tiene esa columna (el envío fallará); el paciente
  cancela con `.update({ estado: 'cancelada' })` sobre una tabla con `status`/'cancelled'; índice ÚNICO en
  (email, created_at); el nombre de la migración dice "fisioncore".
- **Causa del STOP (2026-10-13, forge_intent_log, DB principal, sólo lectura):** el clasificador SÍ pidió
  nebu-client-owned-rows y el reparto SÍ la dio a la migración (6923/7000), pero el plan del Architect decía
  "patients SELECT/UPDATE own appointments", "profiles (… role)" y el índice único; el Implementer obedeció el
  plan. El Architect no veía los patrones. Arreglo C (Samuel): A `c2ae89f` el Architect recibe las reglas de
  los nebu-* pedidos; B el guard RLS quita también las políticas UPDATE/DELETE/ALL que no son sólo de admin
  (`client-write-policy`, fuera storage.* y service_role), con aviso y marca `[CLIENT_WRITE_BLOCKED:…]`.
  Después (Samuel): avisos en llano con botón "Arreglarlo" también en la tarjeta de migración (`01c9275`,
  rlsFixPrompt), columna de rol fuera de user_roles avisada con Arreglarlo (`d193230`) y contrato
  código↔base con UNA reparación automática (columnContract.js + Verifier.repairContract, marca
  `[CONTRACT:n->m]`, consola `[Verifier] contrato…`; en el código real de Fisio Norte detecta 5 fallos:
  contact_messages.status, tabla citas, appointment_date/time, profiles.phone).
  **Check pendiente — UNA generación de Fisio Norte en proyecto NUEVO, consola abierta y logs guardados:**
  N1 el plan no ordena UPDATE de pacientes (si sale, aviso llano + Arreglarlo; STOP si queda en el SQL final);
  N2 sin `role` en profiles o aviso + Arreglarlo (STOP: sale sin aviso); N3 si hubo nombres distintos, línea
  `[Verifier] contrato reparado: n → 0` y el código final coincide con la migración (STOP: el formulario o
  Cancelar usan columnas/tablas inexistentes); N4 al pulsar Arreglarlo la IA crea la función de cancelar y el
  sitio la llama con rpc (STOP: vuelve a crear la política UPDATE). Si la IA acierta a la primera, N3/N4 son
  "no medibles", no fallos.
  **Resultado (Fisio Norte NUEVO `9ff6c2da-c317-4d15-b3aa-398c3a12f836`, 2026-10-13, código en
  nebu-referencias/fisio-norte):** N1 CUMPLE (plan con función `cancel-appointment`, SQL sin UPDATE/DELETE del
  paciente, sin aviso del guard); N2 CUMPLE (rol sólo en user_roles); N3 CUMPLE en tablas/columnas (0
  diferencias, por eso sin línea `[Verifier] contrato`; la reparación automática sigue sin probarse en vivo);
  N4 no medible. **STOP nuevo:** `cancel-appointment` llama `.rpc('cliente_de', { p_user_id })` pero el SQL
  define `cliente_de(_user_id uuid)` → cancelar fallará siempre (403). El revisor de contrato no mira
  parámetros de funciones. Además: `cancel-appointment` recibió nebu-public-form-safe (EDGE_FORM casa
  "appointment"; sin daño esta vez) y ningún flujo crea la cuenta + ficha `clientes` del paciente (→ Roles).
  HECHO (Samuel, A+B, sin check en vivo): el contrato mira también `.rpc('fn', { args })` contra los
  parámetros de las funciones de las migraciones (en el código real detecta `cliente_de.p_user_id` y nada
  más); y en el reparto, las funciones de acción (cancel/update/approve/reschedul…) reciben
  nebu-client-owned-rows, y el alta de usuarios sólo llega a funciones de usuarios/roles/admin.
- (a) CUMPLE (Samuel: cambió de pestaña, nunca se cerró la sesión; la base se creó sin problema). (b) el aviso del búho SÍ salió; falta ver que
  no vuelve tras aplicar. (c) no se hizo. Búho (g): ajustado varias veces a petición de Samuel, última `eafac6b`
  (sin haz, generación 350 px).

## 2. Producto (lo que ve el usuario)

- **"Revisar" el plan — HECHO Y CONFIRMADO (2026-10-09, R1 de Samuel; texto de la ventana acortado).** El botón (antes "Editar el plan")
  abre el plan como texto editable; al enviar, la IA vuelve a planear con la versión del usuario y construye
  directo (src/utils/planEdit.js, marca [PLAN_EDITED] en el pedido). Sólo pregunta otra vez si el plan nuevo
  borra algo que el anterior no borraba. Cómo debía funcionar (Samuel, 2026-10-08): un botón "Revisar" abre el plan en
  grande y **editable con el teclado**. Ejemplo: el plan dice "propongo 3 formas de hacerlo", Samuel escribe
  "de las 3 opciones aplica A" y da enviar; la IA vuelve a leer el plan con esa edición y construye según eso.
- **Aprobación de Unsplash para producción — CÓDIGO HECHO (2026-10-08); check manual en la corrida completa
  del Plan de evaluación (sección 3).** Hoy en demo (50 pedidos por hora). Victor (Unsplash) pide dos pruebas,
  subidas al formulario de la aplicación, no por correo:
  1. **Crédito con enlace UTM:** ya estaba en las reglas de la IA: el footer lleva "Photos via Unsplash" con
     `?utm_source=wyrd_forge&utm_medium=referral` y el nombre de cada fotógrafo usado enlazado a su perfil con
     los mismos UTM (server/unsplash.js). Prueba para Victor: captura con el cursor encima mostrando la URL abajo
     a la izquierda, o captura del código, o video haciendo clic.
  2. **"Download" sólo por las fotos usadas — HECHO:** antes se disparaba para TODO el grupo al buscar. Ahora, al
     terminar la primera generación, el servidor mira en los archivos guardados qué fotos del grupo quedaron y
     avisa sólo por ésas (`POST /api/projects/:id/images/downloads`, log `[images/downloads] … usadas N ·
     triggered=…`). Límite conocido: fotos del grupo añadidas en pedidos POSTERIORES no se avisan. Prueba para
     Victor: el contador de Downloads de la app en Unsplash mayor que 0.
  Pendientes viejos del mismo tema: reserva de imagen del hero, guard anti-duplicado y créditos en el footer
  (rama `claude/keen-mccarthy-oknmc8`), y precisión al atribuir las imágenes (sección 10).
- **Pestaña "Roles" — HECHA y CONFIRMADA (Samuel 2026-10-14: "todo correcto", R1–R5).** Después: sin casilla de
  ficha (se crea sola según el rol) y menús WyrdSelect. Ajustes → Base de datos → Roles (server/projectRoles.js +
  4 endpoints `/api/projects/:id/roles…` con requireProjectOwnership; RolesPanel.tsx). Decisiones de Samuel:
  contraseña la escribe el dueño; ficha enlazada automática (tablas con UNA fila por usuario que apuntan a
  auth.users; pregunta sólo obligatorios que no sabe rellenar; admin sólo crea perfiles); NO crea tipos de rol
  (mensaje: primero con la IA). Borrar exige teclear el correo (también lo comprueba el servidor). Si falla la
  ficha, se deshace la cuenta. **Mundos (Fisio Norte `9ff6c2da`, migración aplicada):** R1 la pestaña muestra
  admin y patient y la lista vacía (STOP: no los ve o error); R2 crear tu correo como admin → en el sitio
  PUBLICADO, en /admin ves citas, pacientes y mensajes (STOP: no deja entrar o /admin sale vacío); OJO: el
  sitio de Fisio Norte NO comprueba el rol en pantalla (cualquier sesión abre /admin; sólo la base protege
  los datos: un paciente en /admin lo ve vacío) — hallazgo para la IA (RequireRole/saas-protected-dashboard-shell
  no se aplicó); R3 crear un paciente (ficha
  `clientes` marcada) → entra y ve su panel sin error (STOP: "sin ficha" o error); R4 cambiar/quitar rol y borrar
  se reflejan al recargar, borrar pide el correo (STOP: borra sin confirmar); R5 en un proyecto sin base o sin
  roles, mensaje explicativo (STOP: error o en blanco). Log de Render: `[roles] <id> · usuario creado rol=…`.
- **(Diseño original de Roles, Samuel 2026-10-13):** Ajustes → Base de datos →
  "Roles". Muestra los roles que tiene la base del proyecto (user_roles / app_role) y botones sencillos para crear
  usuarios con su rol, sin IA ni SQL. Debe crear también la ficha enlazada cuando el rol la necesita (Fisio
  Norte: paciente = cuenta + fila en `clientes` con `user_id`; sin eso nadie entra al panel). Resuelve el **primer admin**: hoy nadie puede crearlo (la función de alta
  exige que quien llama ya sea admin). Lo hace Wyrd desde el servidor, igual en todos los proyectos; sirve aunque
  el sitio no tenga "Registrarse". Opciones descartadas: correo del dueño en la receta (depende de la IA) y "el
  primero que lo reclame" (un desconocido podría quedarse el panel).
- **Menús desplegables con diseño de Wyrd (2026-10-14) — CONFIRMADO (Samuel, D1 y D2):** componente `WyrdSelect` (estilo del selector
  de modo del chat, teclado, portal capa 190) en Roles, Correo y Compartir; ya no queda `<select>` nativo en Wyrd.
  Mundos: D1 se ven y eligen bien con ratón y teclado (STOP: menú nativo azul o no deja elegir); D2 el CRM igual.
- **"¿Olvidaste tu contraseña?" siempre que haya login (Samuel, 2026-10-14, sin check):** capa 1 — con cualquier
  patrón de login/roles/panel se añade `nebu-password-recovery` (withRequiredCompanions; el clasificador no la pidió
  en ninguna de las dos generaciones de Fisio Norte); capa 2 — el contrato del Verifier, si hay
  `signInWithPassword` y ningún `resetPasswordForEmail`, pide a la IA el enlace, `src/pages/ResetPassword.tsx` y la
  ruta (un intento). Fisio Norte 9ff6c2da no la tiene (LoginForm.tsx:39). Mundo P1 — APLAZADO por Samuel a la
  próxima generación completa con panel: `nebu-password-recovery` en `[PatternRetriever] direct:` y el sitio con enlace + /reset-password.
- **BLOQUE DE TIEMPO Y CALIDAD (Samuel, 2026-10-16): va INMEDIATAMENTE después de A–F, antes que cualquier otra
  cosa de la cola** (cambió: ya no "antes del CRM"). PRIMER punto: config de Tailwind restringida por dirección
  (colores sólo de tokens, sin gray-*/blue-*; boxShadow vacío donde la dirección lo prohíbe; la escala de
  borderRadius de la dirección) → las clases prohibidas no hacen nada y su reparación es quitar la clase, sin IA ni
  reescribir el archivo (error imposible por construcción, como DeviceFrame). Raw Paw `2f991e80` tardó 54 min (`[Timing]` architect 139 s · implement
  1771 s · save 1327 s). Palancas medidas: (1) pasos del Implementer en paralelo cuando no dependen entre sí (hoy 49
  en fila); (2) reparaciones que EDITAN el punto (buscar/reemplazar) en vez de reescribir el archivo entero (una
  reparación de 1 hallazgo costó 5075 tokens de salida); (3) colores de paleta de Tailwind → tokens del tema sin IA
  cuando el mapeo es seguro (53 de 99 hallazgos de estilo); (4) contrato código↔base de a un archivo (5 lotes
  cortados a 8192); (5) que el plan de la IA no pida 15 recetas para cada archivo. Meta a fijar en su diseño en frío.
- **Rediseño COMPLETO del CRM (Nebu Studio), visual y funcional (Samuel, 2026-10-14; sin diseño):** incluye sus 7
  `<select>` nativos (ClientProjectPage, contacts/ContactForm, DealsPage, finance/PaymentForm, metrics/Forecast,
  MetricsPage, projects/ProjectForm). No se tocan sueltos: van con el rediseño. Wyrd y el CRM siguen separados.
- **Dictado por micrófono** en el chat (hoy "Próximamente").
- **Paso de colores de "Nuevo proyecto" → "¿Tienes archivos relevantes?" (idea de Samuel, 2026-10-12, sin
  diseño).** Las tarjetas de paleta sobran (la buena es la que decide la IA; la 2.ª salía "Micro SaaS" por
  el falso amigo "sólo"→"solo"). Propuesta: quitar las tarjetas y en su lugar subir archivos del cliente
  (brandbook, logo, PDF) que la primera generación lee. Ojo al diseñar: (1) los archivos viven DENTRO de un
  proyecto y en esa pantalla aún no existe — decidir cuándo se crea; (2) la IA debe seguir decidiendo el
  giro en silencio al crear (decideBusinessTypes → design_types, C1); (3) se junta con "copias guardadas
  también al construir" (sección 3).
- **Plan más claro:** bloque 2 (plan en frases bajo la barra) y la barra 0–5 % al preparar (Z1a): CONFIRMADOS
  2026-10-12 en la generación de la clínica dental. Nombre final de la migración: probablemente resuelto;
  confirmar si se vuelve a ver.
- **Paletas con acento igual al principal (6 de 161, p. ej. Dental Practice):** hoy se usa el secundario
  (K+, `realAccent`). Decisión pendiente de Samuel: recuperar el acento ORIGINAL que guarda la nota
  ("[Accent adjusted from #FBBF24…]", el amarillo "sonrisa" de Dental) en vez del secundario.
- **Aviso del guard de código en lenguaje simple — HECHO (2026-10-12), check manual aplazado** (Samuel: basta
  con las pruebas automáticas; provocarlo gasta créditos). El aviso dice el riesgo en llano ("Tu sitio tiene
  una clave secreta… cualquiera podría copiarla"), la tarjeta dice "Hay algo que arreglar antes de publicar"
  (antes decía "Wyrd corrigió…" aunque este guard nunca corrige) y trae "Arreglarlo (usa créditos)", que manda
  la instrucción técnica a la IA (clientCodeFixPrompt). El guard RLS, que sí corrige, conserva su título.
  Si faltan pasos del plan, el botón primero los completa. Límites del guard que se QUEDAN así (decisión
  2026-10-12): sin memoria de pedidos anteriores, sin alias de import, y en cambios rápidos sólo registro.
- **Tutorial para desarrolladores** — cuando el software esté terminado (Samuel, 2026-10-12). En lenguaje
  llano, con mockup. Dos cosas obligatorias:
  - Decir claramente que el login y el panel de admin sólo se prueban en el sitio PUBLICADO, nunca en el editor.
  - Todo lo demás del panel debe poder recorrerse en el editor. Nunca dejar una sección en blanco por el login
    (esto también es regla para la IA).
- **404 en la barra de páginas del preview (2026-10-12):** `derivePageEntries` (src/utils/projectRoutes.js)
  adivina las rutas por el nombre del archivo (`/auth/login`, `/admin/admindashboard`) en vez de leer las
  rutas reales de `App.tsx` (`/login`, `/admin`). Arreglo propuesto: leer las rutas del router.
- **El sitio generado no trae enlace visible a "Iniciar sesión"** (clínica 1784bf54).
- **La generación tarda ~16 min** desde que no hay tope de pasos (van en secuencia; clínica: implement 722 s).
  Además `date-fns/locale` hace lenta la compilación (445 descargas de esm.sh, una con 408).
- Catálogo de componentes, revisando la licencia de cada uno.
- Mejora de velocidad aparcada: que el preview reuse lo que ya compiló el Verifier (~2–3 s menos).

## 3. Calidad de la IA

- **BLOQUE EN CURSO (Samuel, 2026-10-14): Evaluación + mejora de la IA, opción A.** Fases: **0** leer las
  referencias (9 zips nuevos en nebu-referencias + los 5 de antes; texto extraído en
  `nebu-referencias/_extraidos/`, sin ejecutar nada): ficha funcional + "ADN de diseño" por proyecto, pedido de
  prueba, lista de comprobación, señales de plantilla de Wyrd → documento para Samuel; **1** capacidades: three
  empaquetado en el preview, mecanismo de "kits" (recetas que traen archivos ya hechos = las "skills"), kit 3D
  (motor del búho + escena de bad-form-site-main, el proyecto 3D del amigo de Samuel), anti-plantilla
  (direcciones de arte, kits de secciones, kit GSAP+Lenis, reglas "prohibido" + revisor sin IA, A/B Taste
  Skill); **2** generaciones de evaluación de Samuel con tabla común (+ nota "¿parece plantilla?"); **3**
  arreglos por bloques; **4** verificación visual del 3D. **Puntos de la cola que entran:** sección 8 diseño a
  medida; plugins Taste Skill / Vercel guidelines / Awesome Design; catálogo de componentes; paletas con acento
  igual; "¿Tienes archivos relevantes?"; prompt refiner; P1; reparación de contrato y `.rpc` en vivo; check de
  Unsplash; clasificador pidiendo de más; búho (b); sitio sin comprobar rol en pantalla y sin enlace a
  "Iniciar sesión"; `/admin` en el preview; tablas en inglés; 404 de la barra de páginas; generación de ~16 min
  y `date-fns` lento. **Quedan fuera (bloque propio después):** cumplimiento legal (en la Fase 0 sólo se anota
  qué páginas legales traen las referencias), mejoras de la IA en ediciones (ya existe, copias al construir,
  tipos, Vertigo, forge_patterns), sección 5 y correos con marca. Corrección a la investigación de Samuel: las
  recetas SÍ llegan (`direct: 8`), y no hace falta un tipo de intención nuevo para 3D.
  - **Fase 0 ENTREGADA (2026-10-14):** documento privado https://claude.ai/artifact/6V1NAJFtoBompcQQaKtsjS (14
    proyectos, ADN de diseño de Nebu, señales de plantilla de Wyrd con Vertigo como "antes", 3 caminos de 3D,
    4 pedidos de prueba, tabla de medición, propuesta de Fase 1). Hallazgos clave: casi todo Nebu se hizo con
    Lovable; shadcn casi no aparece en marketing; cada sitio tiene "piezas firma" (grano, cursor, intro,
    marquesina, titular gigante); GSAP+Lenis en 4 de 9; las 5 direcciones de diseño de Wyrd son sólo una
    palabra; 3D = código (búho/eclipse) | modelo cargado (`/3d/mc2.bin` de bad-form) | CSS 3D (túnel de
    ESTP). grad-flow y vsmx guardan el pedido completo a Lovable (material para el prompt refiner).
    **Decidido (Samuel, 2026-10-14):** orden de la Fase 1 = kits → direcciones de arte con reglas → piezas
    firma → GSAP+Lenis → 3D → revisor anti-plantilla; pedidos de prueba 1 (cinematográfico), 2 (tienda grande)
    y 4 (3D). **3D sin modelos cargados** (los usuarios no traerán assets 3D de fuera): sólo kit hecho con
    código + receta de 3D con CSS.
  - **Fase 1 · bloque 1 HECHO (2026-10-14), sin check: mecanismo de kits + kits "firma" y "whatsapp".** Diseño
    revisado con los 8 + 6 puntos de Samuel: catálogo `src/services/kits/catalog.js` (pieza = archivo + versión
    + huella + contrato qué/props/dónde/cuándo NO + dependencias); la IA recibe CONTRATOS (opcionales: "usa
    sólo las que el brief justifique") según la dirección de arte del DESIGN.md (+ WhatsApp si el pedido lo
    menciona; siteInfo no tiene campo WhatsApp: usa el número del pedido o siteInfo.phone); contrato de la
    versión INSTALADA, archivo real si está personalizada; copia SÓLO lo que el código importa (+ dependencias en
    cadena) en cada entrada a verificación de los dos carriles (`withKitPieces`; no resolución virtual: preview
    = publicado); manifiesto `src/kits/manifest.json` (instalada / personalizada = estaba instalada y cambió /
    conflicto = no estaba y hay otra cosa; se reconstruye por huella si se pierde); el candado de pasos quita
    los que tocan el manifiesto; el paso "construir lo que falta" ignora rutas del catálogo. Intro una vez por
    sesión, saltable con clic/Escape, nunca con movimiento reducido; cursor sólo con `pointer: fine` y el
    nativo se oculta tras montarse. Prueba de seguridad del catálogo + compilación real de todas las piezas.
    **Mundos (pedido de prueba 1, cinematográfico):** K1 consola `[Kits] copiadas: …` SÓLO con lo importado y
    manifiesto con versión/huella (STOP: piezas sin usar o sin manifiesto); K2 ≥2 piezas importadas, no
    reescritas (STOP: versión propia al lado); K3 intro una vez por sesión y saltable, sin cursor en móvil y
    nada con movimiento reducido (STOP: bloquea contenido o cursor perdido en táctil); K4 editar una pieza a
    mano + otro pedido → no se pisa, manifiesto "customized" (STOP: la pisa); K5 compila igual (±1 s).
    Medir en la Fase 2 cuántas veces mete la intro (punto 6 de Samuel).
  - **Fase 1 · bloque 2 (direcciones de arte) partido en 3 tras los 9 puntos de Samuel (2026-10-14):** NO elegir
    por el giro (lo deciden posicionamiento, público y material); lo medible en CÓDIGO (tema de Tailwind +
    variables por dirección; la prosa sólo para composición/jerarquía/tono); reglas para las 7 secciones
    comunes; antipatrones por dirección + globales; referencias Nebu sólo en la Fase 0 (la IA nunca las ve);
    material del cliente + plan B (sin material ni plan B no se ofrece); Pop FUERA de la v1; cinematográfica
    con presupuesto de rendimiento y versión móvil degradada; parejas de letras FIJAS (Google Fonts con
    latino, ≤2 familias, ≤3 pesos, swap); precedencia pedido > dirección > defaults con el cambio anotado en
    DESIGN.md. Sub-bloques: **2a** catálogo v1 (versión fija por proyecto, sólo proyectos nuevos); **2b** elegir
    en la pantalla de generación (preguntas de posicionamiento y material, la IA propone 2 con razón, vista
    previa mínima SIN IA, el usuario elige); **2c** lint por dirección + precedencia. La generación de prueba
    (pedido 1) va después de 2a + 2b. **Borrador del catálogo para revisión de Samuel:**
    https://claude.ai/artifact/UBGmabGyUur5wy6zmtPC4Y (decisiones: parejas de letras, radios 0/16/24/0/2,
    cinematográfica en móvil, encaja/no encaja, "prohibido en todas"). v2 del borrador: + la galería de
    `priority-color-palette (1)` (zip nuevo de Samuel, texto en `_extraidos/`) como 8.ª sección común por
    dirección y como pieza de kit "Galería" (3 + (1+2) en escritorio, tira con imán que avanza sola y se pausa
    en móvil, srcset 640/1200, carga diferida, encuadre por foto, pie con crédito real; sólo con ≥5 fotos).
    **v3 REVISADA por Samuel (2026-10-14):** "encaja con" → 4 ejes (precio, tono, qué busca el visitante,
    densidad; los giros sólo como ejemplos que la IA NO recibe); acentos y palabras largas (`lang="es"`,
    `hyphens: auto`, interlínea mínima .95 con mayúsculas acentuadas, máscaras con espacio arriba, prueba con la
    palabra más larga del brief a 360 px); mono de Google como excepción (JetBrains Mono 400 con `text=`);
    geométrica cambia Big Shoulders por Archivo Black; Cormorant 300 sólo en titulares grandes; precedencia
    pedido > identidad real de la marca > dirección > defaults; contraste WCAG AA validado al generar el tema;
    secciones sin datos reales no se generan; WhatsApp de orgánica sólo con número; antipatrones de TEXTO
    ("Bienvenidos a…", "soluciones integrales", titulares que sirven a cualquier empresa).
  - **2a HECHO en código (2026-10-14), SIN check** (se prueba con el pedido 1, después de 2b). Catálogo v4
    en `src/services/design/directions.js` (versión 1 de las 5); `src/utils/directionTheme.js` arma el tema:
    bloque `@theme` marcado en `src/index.css` (toda la escala de radios y sombras, fuentes, curva, duración),
    contraste AA moviendo sólo los neutros (`--brand-on-primary/-accent`; si la marca no pasa con ningún texto,
    aviso en "Color notes" de DESIGN.md), parejas FIJAS (la IA sólo elige 0/1; las fuentes inventadas se
    ignoran), mono de etiquetas con `text=`, `- **Art direction:** <id>@1` y sección "User overrides" en
    DESIGN.md. El preview saca el `@theme` a `<style type="text/tailwindcss">` (`splitThemeBlocks` en
    `server/compiler.js`); el publicado lo compila nativo. Las reglas de la versión fijada viajan al pedido en
    los dos carriles (sin versión = nada); el guardián del CSS repone el tema si la IA lo toca
    (`art direction theme`). GiantHeadline 1.1.0 (la 1.0.0 queda en `history`). Provisional hasta 2b: la
    dirección la sigue eligiendo la IA. Tests: `server/directions.test.js` (12, con Tailwind 4 real).
    **Mundos (pedido 1):**
    - **A1** consola `[Dirección] <id>@1 · letras X + Y`; DESIGN.md con "Art direction", "Labels (mono)" y
      "User overrides"; las letras son una de las 2 parejas de esa dirección.
    - **A2** `src/index.css` trae el bloque `design-direction:theme`; en el preview `rounded-lg` mide lo de la
      dirección (0 en editorial/geométrica, 2 suiza, 16 cinematográfica, 24 orgánica) y en editorial/geométrica/
      suiza no hay sombras aunque el código ponga `shadow-md`.
    - **A3** el publicado se ve igual que el preview en radios, sombras y letras.
    - **A4** los colores de la marca son los del brief; el texto pasa AA (o hay aviso en "Color notes").
    - **A5** titular en mayúsculas sin acentos cortados; ninguna palabra partida a 360 px.
    - **Fallo F1:** preview con esquinas redondeadas en editorial (el `@theme` no llegó al motor del navegador).
      **F2:** publicado distinto del preview. **F3:** consola `restored: art direction theme` en cada paso (la IA
      pelea el tema). **F4:** fuentes fuera de la pareja en el index.html. Ante cualquiera: STOP.
  - **2b HECHO en código (2026-10-14), SIN check.** Diseño revisado por Samuel (E-B, R-A, P-A con matices).
    Paso 3 del asistente SIN vibe: precio, qué busca el visitante y material propio (un clic, opcionales) +
    colores. El brief (una sola llamada) trae parte neutral + 2 bloques de dirección (id, pareja, porqué,
    neutros); las fotos se buscan al proponer. `src/utils/directionProposal.js` arma las 5 opciones con su
    paleta FINAL (miniatura = sitio): recomendadas distintas en ≥2 de 4 rasgos (`TRAITS`: oscuro, serif,
    redondeado, enérgico; con 1 eje editorial+suiza pasaba, contra el propio ejemplo de Samuel), la reemplazada
    con frase fija; paleta completa TOCADA (no la preseleccionada) con fondo claro → cinematográfica fuera del
    frente, en "otras 3" con "tus colores sobre fondo oscuro"; marca que no llega a 3:1 con el fondo → sólo
    superficie con texto claro (aviso en DESIGN.md). Pantalla `DirectionPicker` + `DirectionThumb` (portada
    de cada dirección con marca, frase, colores y una foto reales; menús como barras, sin palabras que el sitio
    quizá no use; letras precargadas máx. 1,5 s). Espera en `forge_projects.pending_generation` (DB principal;
    `server/pendingGeneration.js`, 4 endpoints `/api/projects/:id/pending-generation…`): estado explícito
    `esperando_eleccion`, toma atómica (UPDATE condicionado) → la otra pestaña ve "ya se eligió" y recarga.
    Brief caído: las 5 sin recomendada; al elegir, un reintento con la dirección fija (el búho dice
    "Reintentando el diseño de tu sitio…") y, si vuelve a caer, dirección + colores neutros. Tests:
    `server/directionProposal.test.js` (9), `DesignBriefService.choice.test.ts` (3), `DirectionPicker.test.tsx` (2).
    **REQUIERE** que Samuel aplique la columna (aditiva). Sin ella todo funciona salvo retomar y la protección
    de dos pestañas (consola: `no se pudo guardar la espera`).
    **Mundos (pedido 1, proyecto NUEVO):** B1 paso 3 sin vibe con 3 preguntas + colores · B2 pausa con 2
    tarjetas + "Ver otras 3", consola `[Dirección] propuestas X, Y` distintas · B3 marca/frase/colores reales y
    composición propia; letras sin parpadeo (B3' residuo: Google Fonts no carga desde la red de Samuel) ·
    B4 elegir la NO recomendada sin segunda llamada al brief, DESIGN.md `Art direction: <elegida>@1`, A1–A5 ·
    B5 cerrar la pestaña en la pausa y reabrir → reaparece la elección · B6 regresión `ecd7929b` sin cambios ·
    B7 dos pestañas → una genera, la otra "ya se eligió" · B8 paleta completa clara tocada → cinematográfica
    fuera del frente con la nota · B9 marino en cinematográfica sólo en botones · B10 reemplazada con frase
    fija · **B11 (ajuste 2026-10-15, encaje primero):** con paleta clara tocada + premium y un pedido calmado
    sale UNA recomendada (editorial esperable) y "Ver otras 4"; nunca la geométrica al frente. Consola
    `[Dirección] propuestas <una sola>`. Encaje = no contradice el precio del usuario (`FITS_PRICE`) ni el
    carácter que dedujo la IA (`energy` del brief: calm/loud); la 2.ª debe encajar Y diferir en 2 de 4.
    **STOP:** F1 texto genérico con brief · F2 segunda llamada al brief al elegir · F3 genera sin elegir ·
    F4 al reabrir vacío o genera sin preguntar · F5 miniatura que promete algo que el sitio no trae · F6 dos
    generaciones/cobros · F7 truena o queda en blanco tras elegir con el brief caído.
  - **Check de Parkeame `e887443b` (2026-10-15) → STOP.** OK: B4, B5, B7, A1, F3 (tema repuesto 1 vez), F6.
    Fallaron: B2 (1 recomendada con texto "Dos propuestas"), B3/F5 (miniatura azul y con texto a la izquierda;
    sitio verde neón centrado), A4 (DESIGN.md azul, la IA puso verde a mano en index.css; texto blanco sobre
    neón), A2 (botón `rounded-none`). Causas: paleta preseleccionada del paso 3 tratada como elección; la IA
    podía escribir variables de marca en index.css; la tabla de encaje casi nunca dejaba 2; la miniatura
    cinematográfica contradecía su propia regla. Tiempo 17,7 min (implement 889 s, 35 pasos).
  - **Bloque 1 de arreglos HECHO en código (2026-10-15), SIN check.** (1) Una sola fuente de verdad: DESIGN.md
    manda; `src/theme.css` (variables de marca, texto sobre la marca, `@theme` de la dirección, body) se genera
    de ahí en cada entrada a verificación de los dos carriles (`withDesignTheme`); la IA no puede escribirlo
    (configStepGuard + se descarta) e `index.css` pierde `--brand-*`, `@theme` y bloques del tema (`cleanIndexCss`,
    importa `./theme.css`). Para cambiar un color, la IA edita la tabla de DESIGN.md. (2) Paso 3 sin paleta
    preseleccionada: "¿Tu marca ya tiene colores?" (1–2 colores, se fijan); si no, el brief los toma del pedido
    (`colors_from_description`) y, si tampoco, de la base de paletas del giro (`fallbackPalette`). (3) Fondo
    explícito sólo si el PEDIDO lo dice (`background` del brief): oscuro → todas con neutros oscuros; claro →
    cinematográfica fuera del frente con nota. (4) R-A: 1.ª encaja con todo, 2.ª con al menos uno y distinta;
    texto "Una/Dos propuestas". (5) Portada única en el catálogo (`hero.layout` + `hero.rule`): la regla para la
    IA y la miniatura salen de ahí (prueba); cinematográfica = escena centrada con el producto brillando y
    titular abajo al centro.
    **Mundos (pedido 1, proyecto NUEVO, sin tocar colores en el paso 3):** C1 paso 3 sin paletas, con "¿Tu marca
    ya tiene colores?" · C2 2 recomendadas (cinematográfica + otra) y "Ver otras 3", texto "Dos propuestas" ·
    C3 miniatura cinematográfica VERDE neón y centrada (escena + titular abajo) · C4 DESIGN.md con primario verde;
    `src/theme.css` existe con ese verde e `index.css` empieza con `@import './theme.css';` sin `--brand-` ·
    C5 consola sin `Brief guard: restored`; si la IA tocó index.css: `[Tema] quitado de index.css…`; `[Tema]
    src/theme.css regenerado` · C6 texto oscuro sobre los botones verde neón · C7 regresión: un proyecto viejo
    (sin `@1`) se edita igual que antes. **STOP:** miniatura de otro color que el sitio; `--brand-` en index.css
    tras generar; sitio sin estilos (el import de theme.css no llegó); 404 en el preview por `theme.css`.
  - **Check del bloque 1 POSPUESTO por Samuel (2026-10-15):** se junta con los de los bloques 2 y 3 en UNA
    generación completa (ahorra una). Cada bloque deja su línea de consola propia para separar causas.
  - **Bloque 2 HECHO en código (2026-10-15), SIN check.** (1) Miniatura del panel sólo con construcción propia:
    `preview_html` se guarda si `hasBuiltProject` (true sólo con historial en `forge_intent_log` o con el 1.er
    compile tras una generación NO cancelada; la plantilla no lo activa). Proyectos de prueba ya guardados: sin
    tocar. (2) Segunda pestaña: aviso "El estilo ya se eligió en otra pestaña" + botón Recargar (sin búho ni
    plantilla, sin recarga sola). (3) Búho: destello pequeño de 0,7 s por paso (pulse "step", sin giro; si llega
    otro mientras anima, se ignora); giro completo 1,2 s sólo en hitos (plan listo, todos los pasos escritos) y
    2,5 s al final; una celebración en curso no se reinicia. (4) 404 N-C sin IA: `src/utils/notFoundPage.js`
    con tokens del tema y texto es/en según el idioma del brief ("Esta página no existe", "Volver al inicio").
    **Mundos:** D1 proyecto recién creado: ícono gris en el panel hasta terminar la 1.ª generación (recargar el
    panel durante la elección también da ícono gris); después, su sitio · D1' un proyecto con generación
    cancelada sí guarda miniatura (contenido de la IA, aceptado) · D2 segunda pestaña: aviso + botón Recargar ·
    D3 destello pequeño por paso, giro al tener el plan y al terminar los pasos, celebración final; nunca gira
    sin parar · D4 ruta inexistente: 404 con colores/letras del sitio, en español, con menú y pie.
    **STOP:** panel vacío DESPUÉS de generar; búho girando sin volver a volar; la 404 rompe la compilación.
  - **Bloque 3 (2c, revisor por dirección) HECHO en código (2026-10-15), SIN check.** Reglas leídas del
    catálogo (`versions[n].lint` + `GLOBAL_LINT`, misma versión que la dirección): sombras (escala completa,
    arbitraria, drop-shadow, boxShadow) y degradados (clase y style) donde la dirección no los usa; letras
    prohibidas (index.html, @import CSS, fontFamily en config y código); emojis; titulares centrados (suiza,
    editorial); clases de paleta de Tailwind; blanco/negro puros (sólo prohibidos en cinematográfica); colores
    a mano (clase arbitraria, style, CSS; sin logos/íconos de marca ni `rgba(0,0,0,…)`); `Header` sin
    `--header-h` y `absolute/fixed` arriba de la portada sin `var(--header-h)`; cajitas sólo aviso. Fuera:
    `src/kits/`, `src/components/ui/`, `src/main.tsx`, `src/theme.css`. Botones desde la raíz: `theme.css` con
    `--radius-button` / `--radius-icon-button` / `--header-h`; el Button de la plantilla los usa; arreglo SIN IA
    (Button pierde el `rounded-*`; `<button>` y enlaces-botón → la variable; botones de ícono → la suya). Una vez
    al final de la construcción (dos carriles): sin IA → UNA reparación en lote (sólo se parte por el tope de
    seguridad de 6 archivos / 60k caracteres) → una pasada más. Métrica en `forge_lint_runs` (aplicada por
    Samuel) + marca `[DIRECCIÓN:n->m]`. "User overrides" que el tema entiende: `- radius: 12px`, `- shadows: on|off`.
    Sobre el Parkeame real encontró: top-8 del rótulo (ALERTA sobre el logo), rounded-none del botón (arreglado
    sin IA), grises de la 404, `hsl(221…)` a mano, blancos puros, barrera de cajitas (aviso).
    **Mundos:** E1 consola `[lint] <dir> · encontrado {…}` y `[lint] … sin IA n · reparado a/b`; en Render
    `[lint] <proyecto> · …` (o "sin tabla de métricas") y una fila en `forge_lint_runs` · E2 botón principal de
    la cinematográfica en pastilla, sin `rounded-none` · E3 sin clases de paleta ni colores a mano en
    components/ y pages/ · E4 nada encima del logo · E5 pedir "esquinas de 12 px" → `- radius: 12px` en DESIGN.md
    y botones a 12 px. **STOP:** el arreglo sin IA rompe la compilación; marca logos o kits; la reparación se
    repite más de una vez.
  - **CHECK CONJUNTO pendiente (bloques 1 + 2 + 3) en UNA generación completa:** mundos C1–C8, D1–D4, E1–E5.
  - **Bloque de OBJETOS VISUALES HECHO en código (2026-10-15), SIN check** (entra al check conjunto: es parte del
    pedido 1). Piezas firma SE QUEDAN; esto es un kit aparte. (1) Lista de medios como DATO
    (`src/services/design/media.js`): foto → pantalla real en marco (sólo capturas del cliente) → contar sin
    mostrar → ícono → SVG trazado (declarado, APAGADO: no existe el trazado en Wyrd; T-A) → ilustración SVG
    (último recurso; no en suiza); nunca cajitas. El 3D será una fila más. (2) Plan de objetos en la MISMA
    llamada del planificador (`objects` en su JSON); `src/utils/objectPlan.js` valida y baja de medio con su
    línea; fotos de objeto con tope de 4 búsquedas en paralelo, aceptadas sólo si su descripción contiene las
    palabras que da el planificador (si ninguna sirve, baja de medio: "ninguna foto correspondía"); orgánica
    descarta personas sólo en fotos de BANCO. Quedan en DESIGN.md "## Object photos" (OBJETO: …) y entran al
    aviso de Unsplash. (3) Tratamiento de foto desde el catálogo (`theme.photo`: geométrica = blanco y negro +
    duotono de marca) → `--photo-filter` / `--photo-duotone` en theme.css. (4) Kit "escena": BrandPhoto, Notice,
    GlowBehind (siempre) y DeviceFrame (sólo con capturas del cliente; SÓLO acepta una imagen, nunca contenido).
    (5) Fotos del cliente en la pantalla de elección (U-A): "¿Tienes fotos relevantes?" para todos salvo quien dijo
    "No" a material; chips Portada · Galería · Equipo · Producto · Lugar · Captura de pantalla · Logo + nota libre
    + selección múltiple; aviso inmediato de Portada pequeña (<1600 px) o vertical; viven en
    `pending_generation.uploads` (PATCH …/pending-generation/uploads) y sobreviven a cerrar la pestaña; la
    elección no espera a las subidas pero la generación sí ("Subiendo n de m…"); DESIGN.md "## Client photos"
    con papel y origen CLIENTE (pedido explícito; la Portada del cliente desplaza a la de banco; galería sólo con
    ≥5). (6) V-A: las fotos sin chip ni nota se describen en UNA llamada (Haiku), en segundo plano durante la
    pausa, tope 12; sólo describen y sugieren (la regla depende del chip). OJO: las llamadas sin pedido
    (`x-forge-intent-id`) NO se cobran al usuario: esta lectura, como el brief, la paga Wyrd. (7) Revisor:
    `<img>` sin BrandPhoto (salvo logos/íconos) y DeviceFrame con imagen que no es captura del cliente o con
    contenido dentro. Logo: colores y uso completo siguen en L-A.
    **Mundos (pedido 1, sin subir nada):** G1 consola `[Objetos] plan: …` (teléfono: device-frame → tell sin
    capturas) y `[Objetos] fotos: n búsquedas · correspondían k · bajaron j` · G2 ninguna interfaz de app inventada ·
    G3 cero avisos de cajitas en `[lint]` · G4 todas las fotos con BrandPhoto (filtro de la dirección) · G5 al
    menos una escena con foto de objeto distinta de la del hero (si alguna correspondió) · G6 sólo unos segundos
    más por las búsquedas, ningún paso extra. **Con fotos subidas:** G7 una "Captura de pantalla" sale en el hero
    dentro de DeviceFrame · G8 la subida aparece si no contestaste material y se esconde si dijiste "No" · G9 6
    fotos marcadas Galería de una vez + una Portada con nota · G10 elegir mientras sube: "Subiendo n de m…" y la
    generación empieza al terminar · G11 subir 3 con chips, cerrar y volver: elección + fotos + papeles · G12
    Portada pequeña o vertical avisa al subir · G13 DESIGN.md con "## Client photos" (papel, origen) y la Portada
    del cliente en el hero · G14 objeto sin foto correspondiente baja de medio con su línea. **Medir:** cuántas
    veces sale "ninguna foto correspondía" (si es la mayoría, usar etiquetas de la API o más resultados).
    **STOP:** interfaz inventada; marco sin capturas que no baja de medio; más de 4 búsquedas; el planificador
    deja de devolver `steps` válidos.
  - **Check conjunto en Parkeame `c3eb58e4` (2026-10-15).** OK: C3, C4, C5, C7 (publicado = preview), D1, D2,
    D3, D4, E1, E2, E4, G1, G2, G3, G4, G6 (13,3 min vs 17,7), B5. STOP: (1) GRAVE — lista de espera y contacto
    FALSOS (sin migraciones, `db: no`): el clasificador no pidió `nebu-public-form-safe` esta vez; (2) escenas en
    capa `fixed` que tapan la sección siguiente; (3) aviso falso `[Tema] la IA escribió src/theme.css`. Análisis
    con Samuel (la corrida e887443b gustó más): mi regla de portada fijó "PARKEAME" sobre todas las escenas; la
    regla "nada inventado" quitó el teléfono/QR/pago dibujados; la foto de banco (estudio blanco) no encajaba con
    el estilo; la mecánica de scroll quedó a la suerte (tampoco llegó `high-fidelity-motion-system`).
  - **Arreglos del check HECHOS (2026-10-15), SIN check.** (a) RECETAS OBLIGATORIAS (`src/utils/requiredRecipes.js`):
    cada dirección las declara en el catálogo (`recipes`; cinematográfica: high-fidelity-motion-system,
    scroll-reveal-interaction, framer-motion-hero-entrance) y cada tipo de sección que nombra el pedido
    (formulario → nebu-public-form-safe + rhf-zod-validation); el clasificador sólo AGREGA. Prueba de VARIANZA (3
    corridas del clasificador → mismas obligatorias). F-A: formulario sin migración → un reintento del plan (sólo
    al construir o al crear algo en un proyecto sin base). (b) Kit `ScrollScenes` (sticky dentro de su sección,
    scroll real, título por escena, saltar, apiladas en móvil/reducir movimiento; nunca `fixed`). (c) Medio nuevo
    "ilustración de producto" + kit `ProductIllustration` (notificación / marco de escaneo / pago, estilizadas,
    barras en vez de datos): sólo si el brief dice producto digital y sólo con funciones que el PEDIDO respalda
    (palabras: QR/escanear, pagar, notificación; `featuresStatedIn`). DeviceFrame sigue aceptando sólo `src`.
    (d) Orden de medios por dirección y contexto (`mediaOrder.scene` en cinematográfica: captura real >
    ilustración > contar > ícono > foto); un solo lenguaje visual por película. (e) Fotos: color dominante de
    Unsplash (cinematográfica sólo oscuras) y descripción de relleno = no confirma. (f) Regla de portada para
    películas (cada escena su título). (g) Revisor: `fake-form`, `scene-fixed`, `simulated-data`,
    `illustration-feature`. (h) Aviso de [Tema] sólo si cambió; sin "¿tu marca ya tiene colores?"; búho gira con
    cada paso; barra de desplazamiento por dirección (catálogo `scrollbar`). 404 de Wyrd con radio del tema.
    **Mundos (pedido 1, proyecto NUEVO):** I1 consola `[Recetas] obligatorias: high-fidelity-motion-system
    (dirección dark-cinematic) … nebu-public-form-safe (sección form)` · I2 plan con migraciones, `creando la base
    de datos`, enviar la lista de espera guarda una fila (H1) · I3 hero con `escena/ScrollScenes` copiada, cada
    escena con su título, al terminar la película la página sigue sin capas encima (H2) · I4 DESIGN.md
    `Digital product: yes · Product features: notifications, scan, payments`; ilustraciones de esas tres y ninguna
    otra · I5 ninguna foto de banco dentro de la película; sin "···4521" ni montos exactos · I6 `[lint]` sin
    fake-form / scene-fixed / simulated-data al final · H3 sin aviso falso de [Tema] · H4 paso 3 sin colores ·
    H5 búho gira con cada paso · H6 barra de desplazamiento verde, pastilla, 8 px. **STOP:** ilustración de una
    función no nombrada; capa fixed; formulario falso; plan sin migración tras el reintento; la película no
    avanza con el scroll de la página.
  - **Check de Parkeame `19a1655f` (2026-10-15, del commit abfab2f).** OK: I1 (recetas obligatorias en consola),
    I2 en código (2 migraciones con RLS, base creada, insert real en lista de espera y contacto; H1 —enviar y ver la
    fila— NO se probó), I4, I6, H3-H6. Samuel: "mucho mejor que la 2da", la 1.ª le sigue gustando por la vibra
    (menos imágenes). Hallazgos: el título de cada escena quedaba fuera de pantalla (teléfono de ~620 px en un
    escenario de ~778); la reparación de estilo en lote topó 8192 tokens y sólo cerró 2 de 4 archivos; las 12 fotos
    generales no pasaban el filtro de estilo (entró un teléfono con Alipay sobre blanco); "Nivel 2 · Lugar 14" no
    se marcaba; fotos casi invisibles (brillo 0.72 + foto ya oscura + opacity-20 de la IA). Samuel decidió no
    repetir el check manual de Parkeame y borrará el proyecto de la base.
  - **Arreglos HECHOS (2026-10-15), SIN check manual (decisión de Samuel).** (1) Primera pantalla que cabe, para
    todo hero: ScrollScenes 1.1.0 encoge cada visual al alto que queda (FitVisual; móvil apilado: 55svh);
    ProductIllustration 1.1.0 y DeviceFrame 1.1.0 nunca pasan de 55svh; regla "FIRST SCREEN FITS" en la nota de
    dirección para cualquier hero; revisor `hero-fit` (alto fijo ≥ 600 px dentro de un archivo hero). La IA no
    repite la etiqueta de la escena. (2) R-A: brillo de la cinematográfica 0.72 → 0.9; umbral de foto oscura
    0.12 → 0.22 (`fitsPhotoMood`); revisor `photo-faded` (opacidad < 50 %) con arreglo sin IA. (3) Las fotos
    generales pasan el mismo filtro (`[Fotos] n de m … fuera`). (4) Reparación de estilo de a un archivo por
    llamada (mismos tokens de salida; la entrada repetida va en caché). (5) `simulated-data` marca cualquier
    cifra en textos de ProductIllustration/Notice. Revisor sobre el código real de 19a1655f: photo-faded 1,
    simulated-data 2 ("Nivel 2 · Lugar 14").
  - **Pendiente de medir en la próxima generación real (cualquier pedido cinematográfico):** consola `[Fotos]`;
    títulos de escena visibles a 1366×768; `[lint]` final sin hero-fit / photo-faded / simulated-data; ninguna
    llamada de reparación con `8192 out`.
  - **Bloque con navegador (O-A) HECHO (2026-10-15), SIN check.** Decisiones de Samuel: N-A (en el navegador de
    quien genera) con sus 4 condiciones, mediciones ampliadas, V-A, A3 fuera, contraste sólo reporte.
    (1) Se mide DESDE DENTRO: `src/utils/visualMeasure.js` inyecta en una copia de la vista previa (iframe sandbox
    `allow-scripts`, invisible, 1366×768 y 390×844 una tras otra) un script que mide y avisa con postMessage
    (`src/services/VisualReview.ts`). (2) Modo medición (`window.__WYRD_MEASURE__`, va antes del bundle; el srcdoc
    no tiene URL para `?wyrd-measure=1`): sin transiciones ni animaciones CSS, framer-motion salta animaciones
    (shim `server/previewShims/motion-utils-measure.mjs` → `MotionGlobalConfig.skipAnimations`), IntersectionObserver
    que dice "a la vista" de inmediato (sin esto `whileInView` quedaba en opacidad 0: lo vimos en Chrome), sin la intro
    del kit, imágenes sin carga diferida, espera fuentes e imágenes. (3) Celular: `pointer: coarse`/`hover: none`
    forzados (ScrollScenes ya decide por ancho o puntero). (4) Pestaña oculta o que se oculta: se salta y se registra
    (`[Visual] medición saltada: …`), sin error. Errores y rutas de las copias NO llegan al Studio (window.parent
    reemplazado en la copia). Mide: primera pantalla (titular y botón), menú sin fondo con texto debajo (varias
    posiciones de scroll), desborde lateral (reporta el culpable), texto cortado por un contenedor que recorta
    (incluye el escenario de una película), texto sobre texto y sobre un visual que no es fondo, imágenes rotas;
    contraste sólo reporte. Culpable: el `data-oid` que el compilador YA estampaba para el editor visual (ahora
    también con su línea: `oidLines`), subiendo fuera de kits y primitivas. Reparación: una llamada por archivo,
    con la medición en palabras; se mide una vez más y sólo se queda si compila y mejoró. Marca `[VISUAL:n->m]`.
    **Evidencia (Chrome local, sitio de prueba escrito a mano, también con la versión minificada del build):**
    atrapa menú encimado, texto encimado, desborde (600 px, se sale 242), imagen rota, contraste 1.59:1 y el título
    cortado del ScrollScenes 1.0.0 (no con el 1.1.0); NO marca el texto truncado a propósito, el texto sobre la foto
    de una tarjeta ni los titulares con interlineado .9. ~1.5-2.5 s por tamaño.
    **Mundos (la próxima generación, cualquier pedido):** W1 `[Visual] laptop 1366×768 · celular 390×844 · n
    hallazgos {…} · Xs` y una línea por hallazgo · W2 si hubo reparables: `fixBatch … class="Visual layout problem…"`
    por archivo y `[Visual] reparado x/y` (o "no mejoró: se conserva lo anterior") · W3 el sitio igual o mejor ·
    W4 +≤10 s sin reparaciones · W5 cambiar de pestaña durante la generación → `[Visual] medición saltada`, sin
    error · W6 la vista previa normal no cambia (sin saltos de ruta ni avisos de error por las copias). **STOP:** se
    cuelga o bloquea el guardado; repara algo que estaba bien; aparecen errores o rutas de las copias en el Studio;
    más de 30 s.
  - **Ajustes de Samuel a la revisión visual HECHOS (2026-10-15), SIN check.** (1) DIFERIR, no saltar (D1-A): pestaña
    oculta al terminar → se guarda como siempre y la revisión queda pendiente (`[Visual] pendiente…`); al volver a la
    pestaña corre sobre el código actual SÓLO si src/ no cambió y no hay otra generación, cobrada a la misma
    generación (mismo intent reabierto; el servidor lo cobra como un cargo más); si repara: versión "Revisión visual" en
    el historial + aviso en el chat. Si al aplicar el proyecto cambió o empezó otra generación, no aplica nada ni cierra
    el intent ajeno. (2) Paneles ocultos a propósito fuera: `hidden`, `inert`, `data-state="inactive|closed"`, caja
    colapsada; "cortado" no cuenta lo que queda entero fuera HACIA UN LADO (carrusel) pero sí lo que queda entero
    fuera hacia abajo (el título de una escena). La película se mide escena por escena (sigue el scroll real; las
    inactivas tienen opacidad 0 y aria-hidden). (3) Celular también en CSS: se reescriben las reglas
    `@media (pointer|any-pointer|hover|any-hover)` de las hojas del sitio (incluida la de Tailwind) como en un teléfono.
    (4) "Mejoró" = ningún grupo (tipo, pantalla, archivo) sube y al menos un hallazgo reparable menos (el contraste
    tampoco puede subir). (5) Origen kit (D2 de Samuel): se registra con pieza y versión del manifiesto
    (`kit-escena-scrollscenes-1.1.0`) en `forge_lint_runs` (lane `visual`) y NO se repara en el sitio, salvo lo
    grave (texto cortado al que le falta ≥ 1/3, o botón principal fuera de la primera pantalla).
    **Evidencia Chrome (también minificado):** CSS de teléfono (2 reglas reescritas; "TÁCTIL" en celular, "MOUSE" en
    laptop); pestañas ocultas, acordeones cerrados y diapositivas de carrusel sin alarma; título de escena del kit viejo
    `KIT escena/ScrollScenes (grave)` → se repara en el sitio; con el kit nuevo no aparece.
    **Mundos (próxima generación):** V1 cambiar de pestaña antes de que termine → `[Visual] pendiente…` y al volver
    `[Visual] diferida: …` (+ aviso en el chat si reparó) · V2 sin alarmas de escena contra escena ni de pestañas,
    acordeones o carruseles · V3 un hallazgo de kit sale como `origen: kit (…) · se registra, no se repara` (salvo
    grave) · V4 una reparación que trae algo nuevo: `[Visual] la reparación empeoró …: se conserva lo anterior`.
    **STOP:** la diferida pisa cambios posteriores; corre sobre otro proyecto; repara algo que estaba bien.
  - **Check Raw Paw `dcbe7f7d` (pedido 2, 2026-10-16): STOP, la revisión visual NO llegó a correr.** soft-organic.
    El verify falló 3 veces en `src/lib/cart.ts` ("Expected \">\" but found \"value\"": JSX —el Provider del
    carrito— en un .ts); la reparación con IA reescribía el contenido sin poder cambiar la extensión. La compu se
    suspendió (`ERR_NETWORK_IO_SUSPENDED`) y costó 1 de las reparaciones, pero no fue la causa. Al fallar no se
    guardó nada: se perdieron los 49 archivos (el proyecto quedó en la plantilla). Además: `date-fns` por CDN (453
    descargas, esbuild 8.7 s); el clasificador se cortó en su tope de 768 tokens (lista larga de archivos) y se
    perdió toda la clasificación; y a "Mira el screenshot… ¿lo puedes arreglar?" (en español) Wyrd respondió en
    inglés (correcto: la interfaz estaba en inglés) prometiendo "I'll build it all now" sin construir nada.
  - **Arreglos HECHOS (2026-10-16), SIN check.** F1: un .ts NUEVO con JSX se renombra a .tsx sin IA antes de compilar
    (`src/utils/jsxInTs.js`) y, de respaldo, tras un error de JSX del compilador (sin gastar intento); regla en el
    planificador ("todo archivo con JSX, incluidos los Provider, va en .tsx"). F2-A: si el verify falla en el plan
    lane, lo generado se guarda como versión "Borrador sin compilar: …" en el historial (sin aplicar) y el chat lo
    dice; se restaura y se pide corregir. F3: `date-fns` y sus subrutas se compilan desde el paquete instalado
    (`localPackagesPlugin`). F4: tope del clasificador 768 → 1500 y lectura tolerante (`classifierJson.js`): si la
    respuesta llega cortada se rescatan tipo, riesgo y recetas; sin tipo y riesgo completos sigue siendo
    `parse_error`. **Mundos (repetir pedido 2, compu sin suspenderse ≥ 30 min):** R1 si aparece JSX en un .ts:
    `[Verifier] JSX en .ts → .tsx (sin IA…)` · R2 compile sin `CDN fallback: date-fns` · R3 sin `Invalid or missing
    type` (o `respuesta cortada: se rescataron …`) · R4 si el verify falla: versión borrador en el historial + aviso
    en el chat · y los mundos de la revisión visual (W1-W6, V1-V4).
  - **Re-corrida Raw Paw `2f991e80` (2026-10-16): STOP — el sitio entero cae.** R1 ✓ (el planificador ya puso
    `CartContext.tsx`), R2 ✓ (sin CDN), R3 ✓ (clasificador sin cortar), R4 no aplica (el verify pasó). Raw: un paso
    (`src/data/guides.ts`) falló con `HTTP 520` del servidor y sin reintento → se saltaron `BARFGuides.tsx` y
    `App.tsx` (dependían de él) → `App.tsx` quedó como la plantilla: sin AuthProvider/CartProvider ni rutas →
    "useAuth debe usarse dentro de <AuthProvider>" en el Header y NADA se ve. Además: `AdminLayout.tsx` importaba
    `RequireRole` por default (no existe) y el verify no lo vio porque sólo compila lo alcanzable desde main.tsx
    (las páginas sin ruta nunca se revisan). La revisión visual dijo "0 hallazgos · 4.9s" midiendo la pantalla de
    error (las copias silencian los errores): falso OK. Contrato 50 → 23 (5 lotes cortados a 8192). Estilo: 99
    hallazgos, 73 reparados de a un archivo (19 llamadas, reescritura completa). Tiempo total 54 min.
    Arreglo manual dado a Samuel para verlo: App.tsx con providers y todas las rutas + `export default RequireRole`
    (compilado contra el zip: OK). **Pendiente de diseño en frío (siguiente bloque):** A reintentar 5xx en el
    Implementer; B un paso fallido no salta App.tsx/archivos de cableado (se escriben sin lo que falta); C el verify
    compila TODO src/ (no sólo lo alcanzable); D la revisión visual detecta la pantalla de error (hallazgo grave) y
    nunca reporta "0" sobre un sitio caído; E contrato de a un archivo; F la vista previa (iframe sandbox sin
    allow-same-origin) no tiene localStorage: tras el arreglo manual cayó "Something went wrong in CartProvider —
    Failed to read the 'localStorage' property" (el catch del carrito volvía a llamar a localStorage). Darle a la
    vista previa un almacenamiento en memoria antes del bundle (probar en Chrome que se puede reemplazar dentro del
    sandbox); plan B: regla del revisor que envuelve ese uso en try/catch sin IA. Con los 3 arreglos manuales
    (App.tsx, `export default RequireRole`, try/catch del carrito) el sitio se vio; Samuel borró el proyecto.
  - **Decisiones de Samuel sobre A–F (2026-10-16) — diseño aprobado, orden: A → B → D → C → F → E.**
    A: 2-3 reintentos con espera creciente, para 5xx Y 529 (sobrecarga). B (cambia el enfoque): `App.tsx` lo genera
    Wyrd de forma DETERMINISTA, sin IA (router, providers incl. AuthProvider/CartProvider y layout, derivados de las
    páginas del plan); sale un paso de la fila y su punto de falla. Página que falla tras reintentar: sin ruta ni
    enlace en el menú, y aviso en el chat ("La página Guías no se pudo generar. ¿Reintentar?"); nunca en silencio ni
    página "en construcción". D (la más importante): en la copia de medición se capturan window.onerror, rechazos
    sin manejar, #root vacío o error boundary pintado → resultado "sitio caído" (nunca "0") y el error, con su archivo
    vía sourcemap, entra a la reparación. C: compilar todo src/ + reportar páginas huérfanas (generadas y sin
    conectar) como error aunque compilen. F: almacenamiento en memoria SÓLO en vista previa y copias de medición,
    nunca en el build publicado (prueba que lo confirme); cubre localStorage y sessionStorage y sólo entra si el
    acceso real falla. E: contrato de a un archivo, descartando el archivo si la respuesta llega cortada.
    **Después del bloque de tiempo: check con otro proyecto** (recomendado: pedido 3 "Clínica SER"). Raw Paw:
    Samuel lo vio con los arreglos manuales y visualmente le gusta.
  - **Migraciones de esa corrida (las pegó Samuel, 2026-10-16) — hallazgos para el bloque A-F o el de mejora:**
    (1) `delivery_proofs` se crea DOS veces con columnas distintas: la 0000 (delivery_schedule_id, photo_path,
    delivery_token) y la 0002 (`create table if not exists` con order_id, token, storage_path) → la segunda se salta
    en silencio y su política "client reads own" usa `order_id`, que no existe → la migración 0002 FALLA al
    aplicarse. Falta un revisor de migraciones del mismo lote: misma tabla creada dos veces / columnas usadas en
    políticas que la tabla no tiene. (2) Las tablas están en inglés (name, weight, age, price) y el código mezcla
    español (nombre, peso_kg, edad_meses, precio): el contrato encontró 50 diferencias. Fijar UN idioma de columnas
    para plan, migración y código. (3) El guard quitó "user updates own profile/dogs" y "user deletes own dogs"
    como políticas peligrosas y no dejó reemplazo: el cliente no puede editar su perfil ni sus perros. Si el
    guard quita una política de dueño, que proponga la versión segura (con `with check`) en vez de dejar la
    función rota. (4) `cliente_de()` se define y no se usa (las políticas van por user_id): ruido, no error.
- **Notas de Samuel (2026-10-16), sin diseño:**
  - Editor de código manual: si hay cambios sin guardar y se intenta salir del archivo, pop-up "Guarda o descarta
    los cambios primero".
  - Si sale la caja "Falta una llave para que esto funcione", el búho va ARRIBA de esa caja (no encimado/atrás).
  - Nada de indicadores "[ SCROLL ]" (etiqueta + línea bajo el hero, screenshot 2026-10-16 020731) en NINGUNA
    generación: va a "Nunca en ningún sitio" del catálogo + regla del revisor.
  - **Aclarado (Samuel, 2026-10-16): la respuesta en inglés era correcta** (tenía la interfaz en inglés). Que no
    pudiera arreglar el sitio tras el fallo cae en el pendiente que ya estaba: mejorar la IA de reparación (no la
    generativa). Sin bloque nuevo.
  - **"Actualizar kit" (Samuel, 2026-10-15) — bloque propio, diseño en frío pendiente.** Un hallazgo de origen kit
    avisa; se saca la versión corregida y "Actualizar kit" la aplica a los proyectos con la versión afectada que NO
    estén personalizados (manifiesto + huellas ya existen; el botón/flujo no). Consulta guía: filas de
    `forge_lint_runs` con lane `visual` y claves `kit-…` repetidas entre generaciones.
  - **Wyrd en móvil (M-A, Samuel, 2026-10-15) — SIGUIENTE bloque.** Pantalla de aviso en el Studio (construir), no en
    toda la app; ver sitios ya generados sigue funcionando en el celular. Detección: ancho JUNTO con
    `any-pointer: fine` (un iPad con teclado y trackpad sí entra; una tableta en horizontal puede pasar de 1024 px);
    probar con un iPad antes de darlo por bueno. Aviso útil: botón "Mándame el enlace para seguir en la computadora".
  - **Principios de estilo de Refero (notas de Samuel, 2026-10-15) — bloque propio, diseño en frío pendiente.**
    8 estilos (Raycast, Resend, ORYZO, Superhuman, Structured, Brex, Notion, Composer). Lo que falta en el catálogo:
    (1) rol del acento por dirección: "acción" (suiza: el acento es el botón) o "marca" (cinematográfica, editorial:
    botón neutro, acento en logo/una palabra/arte) + lint (en cinematográfica, acento de fondo en un Button);
    (2) titulares grandes de peso 400-500 en editorial/cinematográfica/suiza (geométrica exenta) + lint de
    font-bold/extrabold en h1/h2; (3) lienzo ≠ blanco: tokens surface-0/1/2, "elevar" = subir un escalón, no sombra;
    (4) neutros teñidos hacia el tono del lienzo y jerarquía de texto en 3-4 opacidades del color de tinta, generados
    en theme.css; (5) vocabulario de radios de 2 valores (lint: más de 3 radios distintos); (6) un solo botón
    relleno por sección (lint por sección); (7) en cinematográfica, brillo y atmósfera sólo en portada y CTA final;
    (8) composiciones: "objeto al centro, texto a los lados" como plantilla de escena de ScrollScenes y "tarjeta
    translúcida sobre foto real" (Notice sobre foto) como punto medio entre foto e ilustración. Opcionales: banda
    oscura de borde a borde en sitios claros (editorial/suiza); resaltar una palabra del titular como pieza firma
    opcional (no regla).
  - **Logo (L-A, después):** subir el logo → sacar sus colores en el navegador + usarlo en menú, pie y favicon.
  - **Pendiente (fuera de 2b):** cerrar la pestaña DURANTE la generación (después de elegir) también la pierde;
    la columna `pending_generation` (estado `elegida`) es la base para retomarla. Diseño en frío propio.
  - **Idea (sin hacer):** contar cuántos proyectos usan cada dirección (columna en `forge_projects`); hoy la
    elección vive en el DESIGN.md de cada proyecto.

- **Plan de evaluación** (diseño en frío propio; DESPUÉS de cerrar los checks de la sección 1, para medir sobre
  la IA ya corregida): (1) Samuel trae proyectos REALES de Nebu (zips de cosas que Wyrd debería poder construir)
  y se revisa si la IA cumpliría las reglas y la arquitectura de Nebu; (2) una corrida completa con un proyecto
  nuevo y un pedido grande y exigente, para comparar con el proyecto real; (3) ideas de mejora ya dadas
  ("skills", plugins de la sección 6).
  - **CLAVE (Samuel, 2026-10-13): modelos 3D con animaciones.** Claude, en un solo prompt, hizo una landing con
    un modelo 3D animado; Wyrd debe poder hacerlo. Es una capacidad NUEVA (no una corrección): seguramente
    requiere librerías 3D en el preview y un patrón que enseñe a usarlas. Diseño en frío propio dentro de la
    evaluación.
  - **PRIMER HALLAZGO — RESUELTO (2026-10-12, capas 1–3):** el plan ya no tiene tope de pasos (Architect a
    16000 tokens, fusible `[PLAN_TRUNCATED:N]`), lo que el código importa y no existe se construye con
    patrones (`[MISSING_BUILT:…]`) y el reparador recibe el contrato de site.ts. Confirmado en la clínica
    1784bf54: 29 pasos con todas las páginas, sin `[Completar]` ni páginas inventadas.
  - **Hallazgos de la clínica 1784bf54 (2026-10-12):**
    - Plan inflado: secciones que nadie pidió (testimonios, estadísticas, galería). HECHO 2026-10-13
      (`322db70`, regla de alcance en el Architect), check (f) en sección 1.
    - SQL: el paciente puede cambiar `status` y fecha de su cita pendiente. HECHO 2026-10-13 (`5fa31f8`: el
      patrón nebu-client-owned-rows prohíbe UPDATE/DELETE del cliente; sus acciones van por función; prueba en
      patternCatalogSafety), check (e) en sección 1. Primer admin → pestaña "Roles" (sección 2).
    - `/admin` en el preview manda al login: choca con "recorrer el panel en el editor" (Patrones, punto 4).
  - **Barbería 23ac1d86 (2026-10-13):** falló en el paso 16 con "Invalid or expired session": era la sesión
    (resuelto en `e16847c`, check pendiente en sección 1), NO la IA. Hasta el paso 15 iba bien.
  - **Hueco del enrutado de patrones (T3): HECHO 2026-10-13 (`a04b74e`)**, check (d) en sección 1. Las funciones
    del servidor se enrutan por su NOMBRE: contacto/reserva/cita… → nebu-public-form-safe; si el nombre dice
    usuario/cuenta/staff/rol sigue con el alta de usuarios.
  - **Copia vieja en forge_patterns:** la IA lee los patrones de registry.ts (bien), pero la copia en la base
    sólo AÑADE y nunca actualiza, así que la búsqueda por significado (sólo cuando el clasificador no elige
    nada) puede traer el texto viejo de un patrón cambiado (p. ej. nebu-client-owned-rows). Baja prioridad.
  - **Check manual pendiente de Unsplash (2026-10-08):** en el navegador ya salió `Unsplash downloads: {used:
    12, triggered: 12, failed: 0}` (2026-10-12). Falta: (a) en el log de Render,
    `[images/downloads] … usadas N · triggered=N failed=0` con N igual a las fotos de Unsplash del sitio, y
    ninguna línea `download triggers` al buscar; (b) en el footer, "Photos via Unsplash" y cada fotógrafo
    enlazan con `utm_source=wyrd_forge&utm_medium=referral` (hacer la captura/video para Victor); (c) el
    contador de Downloads de la app en Unsplash sube. Luego responder a Victor.
- **Patrones:** `nebu-*` y los 9 reescritos salen de 5 proyectos reales de Nebu (nebu-referencias, fuera del
  repo). Pendientes: (1) el clasificador ahora puede pedir hasta 8 — vigilar en la evaluación si pide de más;
  (2) Stripe confirma al volver porque Wyrd despliega las funciones con login obligatorio: para webhooks hace
  falta poder desplegar con `verify_jwt = false`; (3) RAG (supabase-pgvector-rag-storage) bloqueado hasta que
  Wyrd cree agentes de IA dentro de los sitios — reescribirlo entonces; (4) "recorrer el panel en el editor"
  necesita una señal de "estás en el preview" que hoy no existe (los patrones muestran el login en su lugar).
- **Copias guardadas también al construir:** hoy las respuestas usan sola la copia de un PDF/foto ya leído
  (savedReadings.js); al construir todavía hay que adjuntarlo.
- **Reparaciones sin IA (nombre de exportación 2026-10-08; apóstrofo 2026-10-12), en observación:** no se pueden
  provocar a voluntad. Apóstrofo: `'Earth's…'` → una barra en esa línea (y en las demás del archivo con lo
  mismo), sin modelo; el texto visible de JSX no se toca (src/utils/apostropheFix.js, prueba con el compilador
  real). Si Samuel vuelve a ver una sección rota o un `'` visible tras una reparación, revisar la consola
  (`[Verifier] arreglo sin IA`). Los demás errores siguen yendo al modelo (el "detector de destrozos" 2B no se hizo).
- La IA rompe reglas: tocó `package.json` pese a la prohibición y añadió cosas que nadie pidió. HECHO
  2026-10-13 (`322db70`): candado configStepGuard (package.json siempre fuera, lo mantiene la auditoría de
  dependencias; vite.config/tsconfig sólo si el usuario los nombra) + regla de alcance. Check (f).
- Detectar cuando lo pedido YA EXISTE y decirlo. Ojo: rompe las pruebas sobre fixtures ya construidos; necesita
  fixtures vírgenes.
- Recomendaciones de Vertigo: el formulario publicado falla siempre, y además inserta con `status: approved`
  desde el navegador (se salta la moderación). La IA respondió dos veces "no encuentro errores". (El patrón
  nebu-public-form-safe ya enseña a fijar el estado; Vertigo en sí sigue igual.) También en Vertigo
  (2026-10-12): `banxico-exchange-rate` bloqueada por CORS (la función no responde al preflight) y
  `customer_reviews` da 404 (la tabla no existe).
- Precisión al atribuir las imágenes (créditos de Unsplash).
- Textos de las tablas en inglés dentro de un sitio en español.
- Huecos de la revisión de tipos: los cambios rápidos no pasan por ella, y `vite.config.ts` no se revisa.

## 4. Seguridad

- **Deep scan (S4):** botón opcional con IA en Ajustes → Seguridad. Avisa que gasta créditos y sólo sugiere,
  no bloquea. Las reglas fijas (S1), "Arreglar" (S2), el bloqueo al publicar (S3) y la prevención (S5) ya están
  hechos.
- Políticas duplicadas en `profiles` (DB principal): dos UPDATE y dos SELECT iguales. Borrarlas es DDL
  destructivo: exige la frase tecleada.

- **"Ignorar" en Seguridad — HECHO 2026-10-14 (opción A de Samuel), sin check.** El usuario no técnico no decide
  qué ignorar: al pulsar "Arreglar", la IA revisa antes cada hallazgo (SecurityTriage.ts, pedido propio, se cobra
  por tokens): lo arregla sin romper nada (lo normal); si es intencional y AVISO lo ignora sola y lo explica en
  llano ("No cambié esto a propósito"); si es GRAVE y arreglarlo rompería algo, PREGUNTA ("Arreglarlo igualmente"
  / "Dejarlo así"). Reglas fijas sobre la IA: datos personales abiertos, llaves en el navegador, roles desde el
  navegador y tabla sin RLS NUNCA se ignoran; un grave sólo lo ignora una persona (lo comprueba el servidor).
  Guardado en `forge_projects.security_ignored` (jsonb; **la columna la aplica Samuel**); lo ignorado no cuenta
  en el chequeo ni bloquea Publicar; sección "Ignorados" con razón, quién y "Dejar de ignorar". El revisor de la
  generación NO respeta lo ignorado (decisión: no por ahora). **Mundos (Vertigo `087ddaf3`, tiene avisos
  reales):** I1 "Arreglar" → los avisos intencionales salen en "No cambié esto a propósito" y en "Ignorados", y
  siguen ignorados al volver a revisar (STOP: reaparecen); I2 "Dejar de ignorar" lo devuelve (STOP: no vuelve);
  I3 un grave intencional se pregunta y "Dejarlo así" quita el bloqueo de Publicar (STOP: se ignoró solo o sigue
  bloqueando); I4 otro proyecto no hereda ignorados. Log de Render: `[security] … · N ignorados` y
  `ignorado por ai|user`.
  2026-10-14: Render ya corre esta versión (log de Samuel: `[security] 087ddaf3… · base: checked · 0 graves · 2
  avisos · 0 ignorados`). **I1–I4 APLAZADOS por Samuel** (no se pudo pulsar "Arreglar" ahora); Vertigo parte de
  0 graves y 2 avisos.

## 5. Agentes de revisión (sin empezar, diseño en frío propio)

- **Protección contra regresiones:** comprobar que lo que funcionaba siga funcionando después de un cambio de la
  IA (hoy sólo se comprueba que compile).
  - **Pruebas de funcionamiento "estilo Lovable" (Samuel, 2026-10-12):** Lovable escribe y corre scripts de
    prueba contra el backend real del proyecto en su máquina virtual. Decisión de Samuel: se hace con los
    sandboxes del servidor (decisión permanente), no con parches en el navegador. Nunca con la llave service_role.
- Agente de SEO del sitio publicado.
- Agente de velocidad (ya hay base en Ajustes → Analíticas).

## 6. Ideas sin diseño

- **Correos con la marca del sitio:** cuando alguien se registra o inicia sesión en un sitio generado, que le
  llegue un correo (confirmación, bienvenida, recuperar contraseña) con los colores, fuentes y logo de la página.
  Hoy salen con la plantilla genérica de Supabase. Ya existe: Wyrd configura el dominio en Supabase Auth al
  publicar, y la plataforma tiene servicio de correo.
- **"Prompt refiner":** hoy el equipo le da el PDF del cliente a Claude externo para sacar los prompts. Hacerlo
  dentro de Wyrd, como "skills", ANTES de crear el proyecto (pantalla propia o el modal sin proyecto). Para
  diseñarlo hace falta un PDF de ejemplo sin datos sensibles y el mensaje que hoy se usa.
- **Plugins a considerar (no instalar aún):** Taste Skill (probar con A/B dentro de la evaluación de la IA), Web
  design guidelines de Vercel (como revisión antes de publicar; cubre accesibilidad), Awesome Design (catálogo
  de puntos de partida, baja prioridad).

## 7. Cuando Wyrd sea público

- **Dominios, todo por Vercel** (el usuario nunca ve Vercel):
  - Fase 1, conectar un dominio propio: Wyrd lo agrega, muestra los registros DNS y avisa cuando queda activo.
  - Fase 2, comprar dominios: dejar listo el set up (método de pago en Vercel, cobrar al usuario antes de comprar,
    buscador con precio).
  - Al empezar: quitar el código viejo de Cloudflare (`/api/domains`, `DomainsPanel.tsx`).
- Quitar los botones "Próximamente" (Dictar, Comprar créditos). Se quedan mientras Samuel sea
  el único usuario: le sirven de recordatorio.

## 8. Al final de la cola

**Calidad de los sitios generados: diseño a medida + cumplimiento legal** (Samuel unió las dos).
- **Que no parezcan hechos con IA ni plantilla:** nada del aspecto shadcn "de siempre" (tarjetas, botones,
  bordes grises). Cada sitio debe verse hecho a medida para su marca. Es una queja real de la gente.
- **Cumplimiento legal** (quitar las causas comunes de demanda; ninguna lista hace un sitio "imposible" de
  demandar; las plantillas legales las revisa un abogado una vez):
  - Aviso de privacidad, incluido el mexicano con derechos ARCO, y términos y condiciones.
  - Aviso de cookies.
  - Declarar qué datos se recogen, qué terceros los recogen (analytics, pixels, Stripe…) y si el sitio usa IA.
  - Que el usuario pueda borrar lo que subió y su cuenta completa.
  - Datos de usuarios en almacenes privados.
  - Nada de testimonios falsos.
  - Cancelar no más difícil que suscribirse, y nada de renovación automática sin aviso.
  - Darse de baja en cada correo.
  - Precios finales con IVA e identidad del negocio (PROFECO).
  - Accesibilidad WCAG 2.1 AA.
  - Menores de 13 años si aplica.
  - Licencias de fotos y fuentes.
  - Avisos por giro (salud, finanzas).
  - IA del sitio con respuesta ante autolesiones.

  Falta decidir qué se genera solo, qué revisa el agente de seguridad y qué bloquea publicar.

## 9. Aparcado hasta después de lanzar

- Quitar el botón de aprobación cuando el guard RLS no pudo leer el SQL (`unparseable`; sin causa conocida).
- Auditoría del pipeline de publicación.
- **D-2:** aplicar SQL automático cuando sólo añade, y con frase tecleada cuando borra. ABSOLUTO ÚLTIMO.
- Análisis de Dyad, en un clon y con tiempo limitado. `src/pro` NO SE LEE.
- Rotar secretos: `ADMIN_BOOTSTRAP_SECRET`; ubicar la clave `sb_secret_` (equivale a service_role);
  `SUPABASE_MANAGEMENT_TOKEN` es un token con acceso total a la cuenta.
- Auditoría técnica externa de pago (un proveedor, no una sesión).

## 10. Sin confirmar (revisar si sigue vivo)

- Ruta `/api/admin/bootstrap-db` con comentario "TEMPORAL": se decidió conservarla y quitar el comentario.
- `graphify-out/`: ¿se commitean el caché y los `.sig`, o van a `.gitignore`? Hoy quedan sin commit en cada sesión.
- `graphifyy` en `dependencies` de `package.json`: ¿moverlo a devDependencies o quitarlo?
- Render: confirmar en el log de build `Using Node.js version 22.12.0`, sin la advertencia de Vite.
- Pantallas que se veían oscuras dentro de modales claros (contenido de varias pestañas de Ajustes y las 4 de
  inicio de sesión). Probablemente ya resuelto con el sistema visual minimalista (5.5); confirmar a ojo.
- G-3: el pase de contenido por la ruta de origen en renombrados no tiene prueba automática.
- Pruebas de pantalla intermitentes: son las 3 de `src/components/ui/wyrdDialog.test.tsx` (confirmar,
  Cancelar/Escape, pedir un texto) con `Unable to find an accessible element with the role "textbox"`.
  Fallan a veces en la corrida completa y nunca solas (2026-10-12: sola 3/3; 2026-10-13 otra vez "pedir un
  texto", sola 3/3 con y sin cambios). Huele a tiempos/espera. (2026-10-14: la de `RolesPanel.test.tsx` NO era de
  esta familia: el rol por defecto se ponía un instante después del primer pintado; arreglado en el componente.)
- `src/components/InspectorPanel.tsx` no lo importa nadie (código muerto, con un `<select>` nativo). ¿Borrarlo?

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

## Hecho recientemente (una línea cada uno; el detalle está en git)

- 2026-10-13 (tarde): Calidad de la IA, 3 bloques sin check (sección 1, d–f): enrutado de formularios del
  servidor (`a04b74e`), clientes sin UPDATE (`5fa31f8`), plan sólo con lo pedido + candado de configuración
  (`322db70`). `npm test` 916 + 174 en verde, `tsc -b --force` exit 0.

- 2026-10-13: base que se termina sola (`23afd86`, CONFIRMADO: creada → llaves → contrato al 1er intento,
  en paralelo al build); "Eliminar proyecto" del Hub borra también la base (CONFIRMADO); "Bases sin proyecto"
  (CONFIRMADO, 0); búho de Wyrd en chat y generación (`6ce5f00`, CONFIRMADO a ojo); sesión que se renueva
  sola (`e16847c`, check pendiente); atajo "Hub del proyecto" en el menú ☰ del Studio (`0a3b3eb`, sin
  check, pedido de Samuel); búho "Tienes algo pendiente" (`cd68039`, check pendiente).
- 2026-10-12: plan sin tope + construir lo que falta + reparador con contrato (`0e39f11`, CONFIRMADO en la
  clínica); base de datos automática y borrado con el proyecto (`f434517`); reintentos del contrato y
  "Reparar" (`d4fd14a`, CONFIRMADO: la clínica se reparó al 1er intento); pantalla de generación con un solo
  paso y sin %; búho compañero probado y retirado (`8515540`).

- 2026-10-12 (sesión larga): CONFIRMADOS en Render — respuestas con documento comparan solas contra
  src/data/ (A); Resumen de base de datos con los números del proyecto (B); tipo de negocio guardado al
  crear (C1 + pantalla de colores con el giro de la IA, K1); un solo catálogo de patrones (P4a) copiado por
  Render (S1, 40 filas); 17 patrones Nebu (P4b) con regla 9 has_role; cada paso con sus patrones (T3); barra
  0–5 % al preparar (Z1a). Queda fuera de la cola: "español contra base en inglés" (Haiku y Gemini son
  multilingües) y el "tope de 4 parecidos" (ahora sólo rellenan, máx. 2).

- 2026-10-12: las tarjetas del chat (pasos, avisos, cancelado, error) sobreviven a recargar
  (`forge_chat_messages.meta`, columna aplicada por Samuel) y "Retomar desde aquí" funciona tras recargar
  (pedido y modo del historial). CONFIRMADO. Punto rojo de la barra subido 5px (sin check, pedido de Samuel).
- 2026-10-12: cerrar el chat a mitad de un pedido ya no borra el progreso (vive en el estudio); el botón rojo
  ya no se mueve. CONFIRMADO.
- 2026-10-12: Modo Plan CONFIRMADO: "Proponme un plan…" da plan sin construir, y una pregunta normal sigue
  siendo respuesta; fuera los atajos viejos ("plan:", "build a…"). Sólo el mundo D ("plan:") no se probó a mano.

- 2026-10-08: nada corta un proceso a medias: todos los botones que cambian de pantalla avisan (busyRegistry),
  el navegador pregunta al cerrar, y botón "Descartar cambios" en Código.
- 2026-10-08: barra del chat de varias líneas (Enter envía, Shift+Enter salto); "Chat" desde Código/Ajustes
  vuelve al preview.
- 2026-10-08: tarjeta de progreso por etapas reales con frase propia del pedido; tablas de verdad, texto limpio en
  la tarjeta pequeña y respuestas sin emojis.
- 2026-10-08: modo Chat (sólo responde); las respuestas usan las copias guardadas y no prometen acciones.
- 2026-10-08: la IA sabe que ve las fotos y PDFs del proyecto; Unsplash "download" sólo por fotos usadas.
- 2026-10-08: reusar archivos ya leídos (Elegir de Archivos, sin volver a pagar); menús de la barra visibles.
- 2026-10-08: PDFs privados por defecto (la IA los lee con dirección temporal).
- 2026-10-08: ventanas de confirmación propias en vez de los avisos del navegador.
- 2026-10-08: llaves "como Lovable" (tarjeta en el chat + Ajustes → Secretos rehecho; el panel viejo nunca
  mandaba las llaves al proyecto).
- 2026-10-07: adjuntos en el chat (la IA mira las fotos y copia los PDFs, una vez por mensaje).
- 2026-10-06: favicon propio desde Publicar.
- 2026-10-05: archivos del proyecto (subir fotos y documentos; la IA los conoce).
- 2026-10-05: preview igual al publicado; sin marcas de infraestructura en Ajustes.
- 2026-10-01 a 05: agente de seguridad S1, S2, S3 y S5 (chequeo, "Arreglar", bloqueo al publicar, guardias de
  datos personales y regla 9).
- 2026-09-29 a 10-01: publicar en Vercel funciona, con la revisión de tipos y "Arreglar ahora".
- Septiembre: guards RLS / DDL / borrados / código de cliente (G-3 a G-6), rediseño del chat y del navbar,
  sistema visual minimalista, velocidad del carril simple y búsqueda de archivos (la IA ya encuentra los
  archivos que existen).
