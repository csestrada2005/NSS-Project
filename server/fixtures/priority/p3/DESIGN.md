# Design Brief

> This file is the mandatory design source of truth for this project.
> Every generated component must follow it: palette, fonts, tone and imagery.

## Brand

- **Name:** Priority
- **Tagline:** Bienestar para tu futuro
- **Tone of copy:** Cálido y profesional: tutea al lector, habla de su vida antes de hablar de productos, nunca suena a venta de seguros
- **Design direction:** soft-organic
- **Art direction:** soft-organic@2
- **Digital product:** no

## Palette

This table is the ONLY source of the brand colors: `src/theme.css` is generated from it. To change a color, edit this table (never index.css, never theme.css).
Never hardcode hex/HSL values in components.

| Variable | HSL |
| --- | --- |
| `--brand-bg` | `210 30% 97%` |
| `--brand-fg` | `210 60% 10%` |
| `--brand-primary` | `202 69% 10%` |
| `--brand-accent` | `192 76% 63%` |
| `--brand-muted` | `210 20% 41%` |

## Typography

- **Headings:** Montserrat
- **Body:** Nunito Sans
- **Labels (mono):** JetBrains Mono
- The brand's own fonts (line "fonts:" in User overrides) replace the art direction's pair: never add another font.

## Color notes

- --brand-accent (brand color, unchanged) is too close to the background: never use it as text, icons or thin accents on --brand-bg; only as a filled surface (buttons, blocks) with hsl(var(--brand-on-accent)) text.

## Brand sheet

From the client's own files. It wins over the catalog: do not contradict it.

- **Brand colors (from the client's material):** #081F2C Azul marino – Pantone 5395 C (primary), #59CBE8 Cian – Pantone 305 C (accent)
- **Brand fonts (from the client's material):** Gotham Black (heading), Avenir Next (body)
- Font used instead of Gotham Black (paid): Montserrat. Tell the owner they can upload the web license.
- Font used instead of Avenir Next (paid): Nunito Sans. Tell the owner they can upload the web license.
- **Claim:** Bienestar para tu futuro (use it as written: header and page title)
- **Audience:** Personas y familias que buscan claridad y acompañamiento de largo plazo en salud, patrimonio, auto, vida y ahorro para el retiro; no buscan el seguro más barato
- **Sections the client asked for:** Hero / Header; Las cinco áreas de protección; Un acompañamiento que continúa; Formulario de contacto / captación de lead; Respaldo / Aseguradoras; Footer
- **Form fields the client asked for:** Nombre, Número de WhatsApp, Área de interés (Salud / Ahorro y retiro, Mensaje o comentario libre (opcional)
- **Logo rules:** Usar siempre en versiones aprobadas: sin rotar, sin sombra, sin cambiar proporciones ni color; no colocar sobre fondos o plastas no establecidas en el manual; símbolo ® debe aparecer en todas las aplicaciones
- **Avoid (the client forbids it):** Colores fuera de la paleta oficial; Logotipo rotado, con sombra o redimensionado de forma desproporcionada; Fotografía de stock genérica de seguros; Testimoniales, cifras, precios o fechas inventados; Enlazar o mencionar los documentos PDF adjuntos; Logotipos de aseguradoras sin relación vigente y uso de marca confirmado

## Composition

Three decisions made for THIS business before designing. They win over generic recipes and over catalog defaults.

- **Hero protagonist:** illustration — El cliente entregó ilustraciones lineales propias para cada área de servicio; son el corazón visual de la marca y reemplazan cualquier fotografía de stock. The first screen is dominated by it, not by decoration.
- **Hero form:** side_photo — Two columns: headline, one short sentence and ONE main action on one side; ONE large picture (the client's photo or illustration) on the other. The picture is never smaller than the text block.
- **Signature:** La línea de vida —la línea continua con los cinco íconos (salud, ahorro, auto, vida, hogar)— recorre la página como hilo conductor entre secciones, apareciendo como separador y como motivo de los encabezados de cada área (comes from: Ilustración linea-de-vida.webp provista por el cliente). Build it as ONE custom piece used with restraint; do not add other decorative signature effects.
- **Signature kit piece:** firma/LineReveal
- **Signature file:** https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/0b8f217f-linea-de-vida.webp — the client's own image; show it with firma/LineReveal exactly where the signature goes (it reveals itself once; do not wrap it in another animation).
- **Business function:** lead_form (area: Formulario con nombre, número de WhatsApp y área de interés;) — a contact / lead form (the visitor leaves their data). Build the form section ONLY with funcion/LeadForm from the kit (chips, WhatsApp / email, UTMs and consent line included): never a hand-written <form> or a <select>. Its `interests` come from ONE array in src/data/leadInterests.ts that the leads migration also uses for its allowed values.
- **Primary button:** the main hero button goes to the form (href="#contacto"). Do NOT point it at WhatsApp: the client gave no number, so a WhatsApp button would stay pending and dotted.
- **Sections:** 1. Hero / Header, 2. Las cinco áreas de protección, 3. Un acompañamiento que continúa, 4. Formulario de contacto / captación de, 5. Respaldo / Aseguradoras, 6. Footer. The plan derives the pages and sections from this list (plus Header, Footer and contact); do not add a generic about / offers / testimonials set.

## Ficha del cliente

The build follows this sheet. Where it disagrees with a generic Wyrd rule, the sheet wins. Tags: (cliente) the owner said it, (archivo:<name>) it is in their material, (propuesta) proposed by Wyrd for the owner to review.

### Qué es
- Priority es una agencia de acompañamiento en seguros y proyectos de protección patrimonial que ayuda a personas y familias a entender, elegir y dar continuidad a sus coberturas en cinco áreas: salud, ahorro y retiro, auto, vida y hogar. (archivo:Folleto_servicios_Priority_v1 (1).pdf / archivo:Priority_Brief_Landing_P)
- El sitio habla a personas y familias que ya tienen —o están por tomar— decisiones sobre su salud, su patrimonio, su auto, su familia o su ahorro para el retiro; no buscan el seguro más barato, buscan claridad y un acompañamiento de largo plazo en el que puedan confiar. (archivo:Priority_Brief_Landing_Page (1).pdf)

### Hechos
- Nombre de la marca: Priority (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Claim oficial: Bienestar para tu futuro (archivo:Manual de identidad - Priority (1).pdf)
- Founder & CEO: Raymundo Prior (archivo:Manual de identidad - Priority (1).pdf)
- Correo de contacto: raymundoprior@prioritygroup.mx (archivo:Manual de identidad - Priority (1).pdf)
- Teléfono 1: 2227 65 05 27 (archivo:Manual de identidad - Priority (1).pdf)
- Teléfono 2: 2 49 44 64 (archivo:Manual de identidad - Priority (1).pdf)
- Dirección: Paseo sinfonía 1, local 2-11B, Plaza Punta, Sonata Town (archivo:Manual de identidad - Priority (1).pdf)
- Dominio mencionado en fólder: priority.mx (archivo:Manual de identidad - Priority (1).pdf)
- Servicio 1 – Salud: Seguro de gastos médicos mayores (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Servicio 2 – Ahorro, inversión y retiro: Proyectos de ahorro, inversión y retiro (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Servicio 3 – Auto: Seguro de automóvil (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Servicio 4 – Vida: Seguro de vida (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Servicio 5 – Hogar: Seguro de hogar y coberturas patrimoniales adecuadas para cada propiedad (archivo:Servicios Priority (1).pdf)
- Acción post-formulario: el usuario recibe un mensaje por WhatsApp del equipo de Priority (cliente)
- Mensaje de confirmación tras envío: ¡Gracias por escribirnos! El equipo de Priority revisará tu mensaje y se pondrá en contacto contigo por WhatsApp. (cliente)
- Color corporativo principal: Azul marino – Pantone 5395 C | HEX 081F2C (archivo:Manual de identidad - Priority (1).pdf)
- Color corporativo secundario: Cian – Pantone 305 C | HEX 59CBE8 (archivo:Manual de identidad - Priority (1).pdf)
- Tipografía titulares: Gotham Black (archivo:Manual de identidad - Priority (1).pdf)
- Tipografía cuerpo: Avenir Next (Regular / Demi Bold) (archivo:Manual de identidad - Priority (1).pdf)
- Cuáles son las aseguradoras con relación vigente y uso de marca confirmado Por favor proporciona sus logotipos en archivo.: No me las ha pasado el cliente todavía. (cliente)
- El dominio final del sitio es priority.mx, prioritygroup.mx u otro: priority.mx (cliente)
- El formulario debe enviar los datos a un correo, a un CRM, a un webhook o directamente al panel de administración que se construye en paralelo (Esto afecta la integración técnica.): A un CRM dentro de la misma página web, panel de administrador (cliente)
- Tienes un número de WhatsApp Business al que deba redirigir el formulario o algún flujo automatizado configurado: 5534679762 (cliente)
- El símbolo ® ya puede usarse junto al logotipo o el registro de marca sigue en trámite: Si (cliente)
- Deseas incluir en el footer la dirección física (Paseo sinfonía 1, local 2-11B, Plaza Punta, Sonata Town) o solo el correo y teléfono: Si (cliente)
- El campo de 'Mensaje o comentario libre' en el formulario debe ser obligatorio u opcional: Opcional (cliente)

### Reglas obligatorias
- Landing page de una sola página, sin menú de navegación (archivo:Priority_Brief_Landing_Page (1).pdf)
- Diseño mobile-first: la mayoría de leads llegan desde redes sociales en el celular; debe verse igual de bien en mobile que en desktop (archivo:Priority_Brief_Landing_Page (1).pdf)
- Carga rápida: sin elementos pesados que provoquen abandono antes de leer la propuesta (archivo:Priority_Brief_Landing_Page (1).pdf)
- El formulario debe ser fácil de completar desde el teléfono, sin pasos innecesarios (archivo:Priority_Brief_Landing_Page (1).pdf)
- El logotipo debe usarse siempre en sus versiones aprobadas: sin rotar, sin sombra, sin cambiar proporciones ni color (archivo:Manual de identidad - Priority (1).pdf)
- No usar colores fuera de la paleta oficial corporativa (archivo:Manual de identidad - Priority (1).pdf)
- No colocar el logotipo sobre fondos o plastas no establecidas en el manual (archivo:Manual de identidad - Priority (1).pdf)
- No cambiar la tipografía del logotipo, ni aplicarle sombra, ni redimensionarlo de forma desproporcionada (archivo:Manual de identidad - Priority (1).pdf)
- Colocar únicamente los logotipos de aseguradoras con relación vigente y uso de marca confirmado, en una franja secundaria después del contenido principal (archivo:Servicios Priority (1).pdf)
- Estética general: limpia, moderna, con mucho espacio en blanco; usar las ilustraciones lineales de los archivos adjuntos en lugar de fotografía de stock genérica de seguros (archivo:Priority_Brief_Landing_Page (1).pdf)
- Tono de escritura: cálido pero profesional, tuteo ('tu', 'tus'), sin jerga aseguradora, sin venta agresiva (archivo:Priority_Brief_Landing_Page (1).pdf)
- El símbolo ® debe aparecer junto al logotipo en todas las aplicaciones una vez que el título de propiedad sea otorgado; en versiones muy reducidas puede sustituirse por asterisco (archivo:Manual de identidad - Priority (1).pdf)
- Los documentos adjuntos (PDFs) son privados: nunca enlazarlos ni mencionarlos en el sitio (cliente)
- No inventar testimoniales, cifras, precios ni fechas (cliente)

### Textos exactos
- Cada parte de tu vida merece una mirada distinta
- Tu salud, tus proyectos, tus trayectos, las personas que amas y tu hogar necesitan formas distintas de cuidado.
- Priority te ayuda a saber qué proteges y riegas, por qué lo elegiste y cómo darle continuidad.
- Cinco áreas de tu vida. Una conversación que comienza contigo.
- Bienestar para tu futuro
- Poder concentrarte en lo importante
- Darle dirección a tu futuro
- Seguir tu camino con dirección
- Cuidar la continuidad de quienes amas
- Cuidar el patrimonio que habitas
- Priority no toma las decisiones por ti ni promete que nada inesperado ocurrirá. Te aporta contexto para elegir y claridad para comprender la protección que construyes, utilizas y revisas a lo largo del tiempo.
- ¿Qué necesitas proteger, revisar o construir?
- Empezamos por entender tu situación.
- Los seguros son emitidos por sus respectivas aseguradoras y se rigen por las condiciones de cada póliza. Priority te acompaña en su elección, comprensión y seguimiento, conforme al alcance del servicio acordado.
- ¡Gracias por escribirnos! El equipo de Priority revisará tu mensaje y se pondrá en contacto contigo por WhatsApp.
- Tu salud ocupa el centro. El seguro se vuelve más fácil de entender.
- Sabes dónde estás y qué estás construyendo.
- Sabes por dónde comenzar cuando el camino se interrumpe.
- Tu decisión tiene un propósito claro para las personas que amas.
- Sabes qué cuidas y qué queda fuera.
- Las pólizas son emitidas por aseguradoras con las que trabajamos y cuyos productos estamos autorizados a comercializar.
- La vida cambia. Tus proyectos también requieren revisarse.

### Estructura
#### 1. Hero / Header
- Logotipo: priority-logo-horizontal-clear.png (logo horizontal Priority con escudo azul y texto 'PRIORITY' en azul marino) centrado o alineado a la izquierda en la parte superior (archivo:Priority_Brief_Landing_Page (1).pdf)
- Claim bajo el logotipo: 'Bienestar para tu futuro' (archivo:Manual de identidad - Priority (1).pdf)
- Título principal (H1): 'Cada parte de tu vida merece una mirada distinta' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Subtítulo: 'Tu salud, tus proyectos, tus trayectos, las personas que amas y tu hogar necesitan formas distintas de cuidado.' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Frase de apoyo: 'Cinco áreas de tu vida. Una conversación que comienza contigo.' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- CTA primario (botón): 'Cuéntanos qué necesitas proteger' — ancla al formulario de contacto (archivo:Priority_Brief_Landing_Page (1).pdf)
- Elemento visual: ilustración linea-de-vida.webp (línea de vida con cinco iconos: cruz médica, planta, auto, dos personas y casa) usada como separador visual o decoración inferior del hero (propuesta)
#### 2. Las cinco áreas de protección
- Encabezado de sección: 'En Priority comenzamos por entender qué significa cada área para ti. Después te ayudamos a elegir las herramientas adecuadas, a comprender cómo funcionan y a revisar si siguen respondiendo a tu vida con el paso del tiempo.' (archivo:Servicios Priority (1).pdf)
#### 3. Un acompañamiento que continúa
- Título de sección: 'La vida cambia. Tus proyectos también requieren revisarse.' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Párrafo principal: 'Priority no toma las decisiones por ti ni promete que nada inesperado ocurrirá. Te aporta contexto para elegir y claridad para comprender la protección que construyes, utilizas y revisas a lo largo del tiempo.' (archivo:Servicios Priority (1).pdf)
- CTA secundario (botón o enlace): 'Cuéntanos qué necesitas proteger, revisar o construir' — ancla al formulario (archivo:Folleto_servicios_Priority_v1 (1).pdf)
#### 4. Formulario de contacto / captación de lead
- Pregunta invitadora como encabezado del formulario: '¿Qué necesitas proteger, revisar o construir?' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Frase de apoyo bajo el encabezado: 'Empezamos por entender tu situación.' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Campo 1: Nombre (archivo:Priority_Brief_Landing_Page (1).pdf)
- Campo 2: Número de WhatsApp (contacto) (cliente)
- Campo 3: Área de interés (selector o botones de opción: Salud / Ahorro y retiro / Auto / Vida / Hogar / Más de una) (archivo:Priority_Brief_Landing_Page (1).pdf)
- Botón de envío: texto a definir en diseño, tono cálido y sin presión (cliente)
- Mensaje de confirmación tras envío exitoso: '¡Gracias por escribirnos! El equipo de Priority revisará tu mensaje y se pondrá en contacto contigo por WhatsApp.' (cliente)
#### 5. Respaldo / Aseguradoras
- Franja secundaria y discreta, después del formulario (archivo:Priority_Brief_Landing_Page (1).pdf)
- Texto introductorio breve: 'Las pólizas son emitidas por aseguradoras con las que trabajamos y cuyos productos estamos autorizados a comercializar.' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Espacio reservado para logotipos de aseguradoras con relación vigente y uso de marca confirmado (pendiente de provisión por el cliente) (archivo:Servicios Priority (1).pdf)
- Texto legal: 'Los seguros son emitidos por sus respectivas aseguradoras y se rigen por las condiciones de cada póliza. Priority te acompaña en su elección, comprensión y seguimiento, conforme al alcance del servicio acordado.' (archivo:Servicios Priority (1).pdf)
#### 6. Footer
- Logotipo Priority (versión apropiada según fondo): priority-logo-horizontal-dark-bg.png (escudo cian con P blanca sobre fondo oscuro) si el footer es oscuro; priority-logo-horizontal-clear.png si es claro (archivo:Priority_Brief_Landing_Page (1).pdf)
- Claim: 'Bienestar para tu futuro' (archivo:Manual de identidad - Priority (1).pdf)
- Correo: raymundoprior@prioritygroup.mx (archivo:Manual de identidad - Priority (1).pdf)
- Teléfono: 2227 65 05 27 (archivo:Manual de identidad - Priority (1).pdf)
- Aviso de derechos reservados: texto con año y nombre de la marca (cliente)

### Pendientes
- ¿Tienes un Aviso de Privacidad redactado? Si es así, ¿lo subimos como página aparte o como modal?

## Repeating blocks

The client's material repeats the same set of fields several times. Build that section ONLY from the data file Wyrd wrote (never retype, shorten or add texts, bullets or facts):

- **Block:** Áreas · file: `src/data/areas.ts` · export: `areas` (5 items) · fields: `areasFields`
  - Fields in order: titulo (Título), frase (Frase), herramienta (Herramienta), detalle (Detalle), que_cambia_para_ti (Lo que cambia para ti) ★ highlight.
  - Paint every field in that order. The ★ highlight goes in a box with an accent border and its label. The ◆ long field goes in a CLOSED accordion. On desktop the image and the text alternate sides; on mobile the image goes on top (`image` is set only when a client file matches the item). Give each item's element id={item.id} (the signature points link to it). If the business function is lead_form and the item title is one of the form interests, add a <PreselectLink interest={title}>.

## User overrides

Changes the user explicitly asked for. They win over the art direction; never "correct" them back.

- fonts: Montserrat 900 / Nunito Sans 400
- Owner answer — ¿Cuál es el siguiente paso que esperas que el usuario tome después de dejar sus datos: recibir una llamada, un email, acceso a un panel, o algo más? → Recibir un mensaje por WhatsApp del equipo de Priority. Mostrar: “¡Gracias por escribirnos! El equipo de Priority revisará tu mensaje y se pondrá en contacto contigo por WhatsApp."

## Imagery

Ilustraciones lineales minimalistas en azul marino y cian sobre fondo blanco; sin fotografía de stock de seguros
Use real photography from images.unsplash.com relevant to the domain. Never use
emoji placeholders or plain colored divs. Every image needs a descriptive alt
attribute and an aspect-ratio class.

## Approved Image Pool

Use ONLY these stock images, plus the client photos and object photos listed in this file. Choose by description. Keep URL params as given.

Row 1 is marked HERO in the Role column: that image is reserved exclusively for the hero section and must NOT be reused in any other section.

| URL | Description | Credit | Role |
| --- | --- | --- | --- |
| https://images.unsplash.com/photo-1532377416656-e35d0e574765?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8MXx8bGluZSUyMGlsbHVzdHJhdGlvbiUyMGZhbWlseSUyMHByb3RlY3Rpb258ZW58MHwwfHx8MTc5MzUyMjMwNHww&ixlib=rb-4.1.0&q=80&w=1080 | yellow family sign | [Sandy Millar](https://unsplash.com/@sandym10?utm_source=wyrd_forge&utm_medium=referral) | HERO (exclusive) |
| https://images.unsplash.com/photo-1679165806351-728a24f0635b?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8Mnx8bGluZSUyMGlsbHVzdHJhdGlvbiUyMGZhbWlseSUyMHByb3RlY3Rpb258ZW58MHwwfHx8MTc5MzUyMjMwNHww&ixlib=rb-4.1.0&q=80&w=1080 | a wooden box with a picture of elephants on it | [Surja Sen Das Raj](https://unsplash.com/@surjasendas?utm_source=wyrd_forge&utm_medium=referral) |  |
| https://images.unsplash.com/photo-1782402942468-4801cb433d40?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8NHx8bGluZSUyMGlsbHVzdHJhdGlvbiUyMGZhbWlseSUyMHByb3RlY3Rpb258ZW58MHwwfHx8MTc5MzUyMjMwNHww&ixlib=rb-4.1.0&q=80&w=1080 | Neon outline family watching TV with party decorations | [Declan Sun](https://unsplash.com/@declansun?utm_source=wyrd_forge&utm_medium=referral) |  |
| https://images.unsplash.com/photo-1637763723578-79a4ca9225f7?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8MXx8bWluaW1hbGlzdCUyMGluc3VyYW5jZSUyMGNvbmNlcHQlMjBhcnR8ZW58MHwwfHx8MTc5MzUyMjMwNXww&ixlib=rb-4.1.0&q=80&w=1080 | a magnifying glass sitting on top of a piece of paper | [Vlad Deep](https://unsplash.com/@vladdeep?utm_source=wyrd_forge&utm_medium=referral) |  |
| https://images.unsplash.com/photo-1730472528771-e19d425bc597?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8M3x8bWluaW1hbGlzdCUyMGluc3VyYW5jZSUyMGNvbmNlcHQlMjBhcnR8ZW58MHwwfHx8MTc5MzUyMjMwNXww&ixlib=rb-4.1.0&q=80&w=1080 | A purple and white room with a sculpture of a birdcage | [Creatvise](https://unsplash.com/@creatvise?utm_source=wyrd_forge&utm_medium=referral) |  |
| https://images.unsplash.com/photo-1644251966592-64ea9643d803?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8NHx8bWluaW1hbGlzdCUyMGluc3VyYW5jZSUyMGNvbmNlcHQlMjBhcnR8ZW58MHwwfHx8MTc5MzUyMjMwNXww&ixlib=rb-4.1.0&q=80&w=1080 | a small white object sitting on top of a purple surface | [Shubham Dhage](https://unsplash.com/@theshubhamdhage?utm_source=wyrd_forge&utm_medium=referral) |  |
| https://images.unsplash.com/photo-1704213684422-cd2543e560d6?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8NXx8bWluaW1hbGlzdCUyMGluc3VyYW5jZSUyMGNvbmNlcHQlMjBhcnR8ZW58MHwwfHx8MTc5MzUyMjMwNXww&ixlib=rb-4.1.0&q=80&w=1080 | a close up of a glass door with the word minimal on it | [Claudio Schwarz](https://unsplash.com/@purzlbaum?utm_source=wyrd_forge&utm_medium=referral) |  |

## Client photos

Photos the CLIENT uploaded. Their role and note are an EXPLICIT REQUEST: use each one where it says, before any stock photo and over your own preference. Show them with BrandPhoto (logos keep their real colors).
- role "hero": it IS the hero image (replaces the stock HERO).
- role "screenshot": the only images allowed inside DeviceFrame.
- role "logo": the brand logo in the header and the footer.
- a note starting with [fondo-claro]: that image has its own opaque light background. Wyrd blends it into the page by itself: add no colored panel behind it and never crop it.
- role "illustration": the own artwork of the client, pattern or print: show it whole (never crop it as a photo, never recolor it, no photo treatment) and use it as a pattern, sticker or collage piece.

| URL | Role | Note | Origin |
| --- | --- | --- | --- |
| https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/49169900-priority-logo-horizontal-dark-bg.webp | logo | Logo claro, hecho para fondo oscuro: úsalo solo sobre fondo oscuro (el header va oscuro). | CLIENTE |
| https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/16f02dcd-vida.webp | illustration | [fondo-claro]  | CLIENTE |
| https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/184ebe8a-salud.webp | illustration | [fondo-claro]  | CLIENTE |
| https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/0b8f217f-linea-de-vida.webp | illustration | [fondo-claro]  | CLIENTE |
| https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/b6132535-hogar.webp | illustration | [fondo-claro]  | CLIENTE |
| https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/b2566408-auto.webp | illustration | [fondo-claro]  | CLIENTE |
| https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/279173cc-ahorro-retiro.webp | illustration | [fondo-claro]  | CLIENTE |
| https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/be95be0a-9763-4ad4-813e-8a1356e465be/2ceecd94-priority-logo-horizontal-clear.webp | logo |  | CLIENTE |

## Section forms

The form each section was planned and built in (from the box in the art direction). When changing a section, keep its form unless the content changed; keep the rhythm (no more than 2 in a row).

| Section file | Planned | Built |
| --- | --- | --- |
| AcompañamientoSection.tsx | big_phrase | big_phrase |
| AreasSection.tsx | uneven_blocks | uneven_blocks |
| AseguradorasSection.tsx | free | free — secondary trust band: intro text, pending insurer logo placeholder (preview-only note), legal disclaimer |
| ContactSection.tsx | form | form |
| HeroSection.tsx | photo_text | side_photo |
