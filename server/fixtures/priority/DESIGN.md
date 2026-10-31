# Design Brief

> This file is the mandatory design source of truth for this project.
> Every generated component must follow it: palette, fonts, tone and imagery.

## Brand

- **Name:** Priority
- **Tagline:** Bienestar para tu futuro
- **Tone of copy:** Cálido pero profesional, en segunda persona, sin jerga aseguradora; habla de vida y decisiones, no de productos
- **Design direction:** minimal-swiss
- **Art direction:** minimal-swiss@2
- **Digital product:** no

## Palette

This table is the ONLY source of the brand colors: `src/theme.css` is generated from it. To change a color, edit this table (never index.css, never theme.css).
Never hardcode hex/HSL values in components.

| Variable | HSL |
| --- | --- |
| `--brand-bg` | `202 30% 7%` |
| `--brand-fg` | `202 12% 94%` |
| `--brand-primary` | `202 69% 10%` |
| `--brand-accent` | `192 76% 63%` |
| `--brand-muted` | `202 8% 64%` |

## Typography

- **Headings:** Montserrat
- **Body:** Nunito Sans
- **Labels (mono):** IBM Plex Mono
- The brand's own fonts (line "fonts:" in User overrides) replace the art direction's pair: never add another font.

## Color notes

- --brand-primary (brand color, unchanged) is too close to the background: never use it as text, icons or thin accents on --brand-bg; only as a filled surface (buttons, blocks) with hsl(var(--brand-on-primary)) text.

## Brand sheet

From the client's own files. It wins over the catalog: do not contradict it.

- **Brand colors (from the client's material):** #081F2C Azul marino — Pantone 5395 C (primary), #59CBE8 Cian — Pantone 305 C (accent)
- **Brand fonts (from the client's material):** Gotham Black (heading), Avenir Next (body)
- Font used instead of Gotham Black (paid): Montserrat. Tell the owner they can upload the web license.
- Font used instead of Avenir Next (paid): Nunito Sans. Tell the owner they can upload the web license.
- **Claim:** Bienestar para tu futuro (use it as written: header and page title)
- **Audience:** Personas y familias que buscan claridad y acompañamiento profesional para decisiones sobre su salud, patrimonio, auto, familia y ahorro para el retiro
- **Sections the client asked for:** Header / Hero; Las cinco áreas de protección; Un acompañamiento que continúa; Formulario de captación de lead; Footer
- **Form fields the client asked for:** Nombre completo, Teléfono o correo electrónico de contact, Área de interés (Salud / Ahorro, inversi
- **Logo rules:** Usar siempre en versiones aprobadas: sin rotar, sin sombra, sin cambiar proporciones ni color. No aplicar sobre fondos no establecidos en el manual.
- **Avoid (the client forbids it):** Fotografía de stock genérica de seguros; Logotipos de aseguradoras sin relación vigente confirmada y uso de marca autorizado; Colores fuera de la paleta oficial; Sombra en el logotipo; Rotación del logotipo; Cambio de tipografía del logotipo

## Composition

Three decisions made for THIS business before designing. They win over generic recipes and over catalog defaults.

- **Hero protagonist:** big_text — El copy de Priority es su activo más fuerte: la frase 'Cada parte de tu vida merece una mirada distinta' comunica la promesa antes que cualquier imagen. The first screen is dominated by it, not by decoration.
- **Hero form:** big_text — Typography is the hero: a very large headline (GiantHeadline when it is offered, capped so it fits the first screen height), a short line and ONE main action. No photo behind the headline.
- **Signature:** El escudo del isotipo, partido en dos mitades por su abertura interior, se convierte en el separador de sección: una línea que abre y cierra cada bloque igual que el escudo divide asegurado de aseguradora (comes from: Racional del isotipo en el Manual de identidad Priority v1.0 — 'una abertura que divide al escudo en dos: una parte repr). Build it as ONE custom piece used with restraint; do not add other decorative signature effects.
- **Business function:** lead_form (area: Salud, Ahorro/Retiro, Auto, Vida, Hogar) — a contact / lead form (the visitor leaves their data; Wyrd already knows how to build and save it).
- **Sections:** 1. Header / Hero, 2. Las cinco áreas de protección, 3. Un acompañamiento que continúa, 4. Formulario de captación de lead, 5. Footer. The plan derives the pages and sections from this list (plus Header, Footer and contact); do not add a generic about / offers / testimonials set.

## Ficha del cliente

The build follows this sheet. Where it disagrees with a generic Wyrd rule, the sheet wins. Tags: (cliente) the owner said it, (archivo:<name>) it is in their material, (propuesta) proposed by Wyrd for the owner to review.

### Qué es
- Priority es una agencia de seguros y asesoría financiera mexicana que acompaña a personas y familias en la protección de su salud, auto, hogar, vida y ahorro a lo largo del tiempo. (archivo:Folleto_servicios_Priority_v1 (1).pdf, archivo:Priority_Brief_Landing_Pa)
- El sitio habla a personas y familias que buscan claridad y acompañamiento profesional para tomar decisiones sobre su patrimonio, no necesariamente el seguro más barato. (archivo:Priority_Brief_Landing_Page (1).pdf)
- La landing es la primera puerta digital de la marca: capta y califica leads que llegan desde redes sociales o campañas. (archivo:Priority_Brief_Landing_Page (1).pdf)

### Hechos
- Nombre de la marca: Priority (archivo:Manual de identidad - Priority (1).pdf)
- Claim oficial de la marca: Bienestar para tu futuro (archivo:Manual de identidad - Priority (1).pdf)
- Founder & CEO: Raymundo Prior (archivo:Manual de identidad - Priority (1).pdf)
- Email de contacto: raymundoprior@prioritygroup.mx (archivo:Manual de identidad - Priority (1).pdf)
- Teléfonos: 2227 65 05 27 / 2 49 44 64 (archivo:Manual de identidad - Priority (1).pdf)
- Dirección: Paseo sinfonía 1, local 2-11B, Plaza Punta, Sonata Town (archivo:Manual de identidad - Priority (1).pdf)
- Sitio web mencionado en el manual: PRIORITYGROUP.MX / priority.mx (archivo:Manual de identidad - Priority (1).pdf)
- Área 1 — Salud: Herramienta: seguro de gastos médicos mayores (archivo:Servicios Priority (1).pdf)
- Área 2 — Ahorro, inversión y retiro: Herramientas: proyectos de ahorro, inversión y retiro (archivo:Servicios Priority (1).pdf)
- Área 3 — Auto: Herramienta: seguro de automóvil (archivo:Servicios Priority (1).pdf)
- Área 4 — Vida: Herramienta: seguro de vida (archivo:Servicios Priority (1).pdf)
- Área 5 — Hogar: Herramienta: seguro de hogar y coberturas patrimoniales adecuadas para cada propiedad (archivo:Servicios Priority (1).pdf)
- El formulario debe segmentar por área de interés con 5 opciones (Salud, Ahorro / Retiro, Auto, Vida, Hogar) (cliente)
- No se muestran logotipos de aseguradoras: el dueño no tiene ninguna relación vigente confirmada actualmente (cliente)
- Texto legal disponible: 'Los seguros son emitidos por sus respectivas aseguradoras y se rigen por las condiciones de cada póliza. Priority te acompaña en su elección, comprensión y seguimiento, conforme al alcance del servicio acordado.' (archivo:Servicios Priority (1).pdf)
- Cuál es el URL definitivo del sitio que debe aparecer en el footer (el manual menciona tanto PRIORITYGROUP.MX como priority.mx) Cuál es el correcto: Priority.mx (cliente)
- El nombre completo del lugar en la dirección es 'Sonata Town' o es otro El manual lo escribe así pero puede ser un nombre comercial que deba confirmarse.: Sonata Town (cliente)
- Qué texto debe decir el botón CTA principal en el hero (ej. 'Cuéntanos qué necesitas' / 'Quiero hablar con Priority') y el botón de envío del formulario: "Quiero hablar con Priority", el botón de envio debe decir "Enviar" (cliente)
- El campo de contacto del formulario debe pedir solo teléfono, solo email, o permitir ambos a elección del usuario: Ambos (cliente)
- Hay algún campo adicional que el equipo necesite capturar en el formulario para dar seguimiento (por ejemplo, ciudad, nombre de empresa): No (cliente)
- Tienes los logotipos de aseguradoras con relación vigente para agregar la sección de respaldo en el futuro Cuando estén listos, confirmar uso de marca antes de publicarlos.: No, los doy después (cliente)
- Tienes versión digital del logotipo en alta resolución (SVG o PNG transparente) lista para usar en el sitio, además del archivo ya adjuntado: Si (cliente)
- El material trae una instrucción que no pude aplicar sola: «13. La instrucción del material 'Colocar aquí únicamente los logotipos de aseguradoras con relación vigente y uso de mar». Cómo la resolvemos: No tengo los logotipos, por ahora solo pon placeholders (cliente)

### Reglas obligatorias
- 1. Landing page de una sola página (single scroll) (archivo:Priority_Brief_Landing_Page (1).pdf)
- 2. No mostrar logotipos de aseguradoras hasta que el dueño confirme relaciones vigentes y uso de marca. (cliente)
- 3. El formulario debe captar nombre, datos de contacto y área de interés (5 opciones: Salud, Ahorro/Retiro, Auto, Vida, Hogar). (cliente)
- 4. El logotipo debe usarse siempre en sus versiones aprobadas: sin rotar, sin sombra, sin cambiar proporciones ni color. (archivo:Manual de identidad - Priority (1).pdf)
- 5. No aplicar el logotipo sobre fondos o plastas no establecidos en el manual de marca. (archivo:Manual de identidad - Priority (1).pdf)
- 6. No cambiar la tipografía del logotipo ni de los elementos de identidad. (archivo:Manual de identidad - Priority (1).pdf)
- 8. Diseño mobile-first: la mayoría de leads llegan desde redes sociales en celular. (archivo:Priority_Brief_Landing_Page (1).pdf)
- 9. Carga rápida: evitar elementos pesados (sin fotografía de stock genérica de seguros; usar ilustraciones lineales sutiles). (archivo:Priority_Brief_Landing_Page (1).pdf)
- 10. El formulario debe ser fácil de completar desde el teléfono, sin pasos innecesarios y con la mínima fricción posible. (archivo:Priority_Brief_Landing_Page (1).pdf)
- 11. Tono cálido pero profesional, en segunda persona ('tu', 'tus'), sin jerga aseguradora ni lenguaje de venta agresivo. (archivo:Priority_Brief_Landing_Page (1).pdf)

### Textos exactos
- Bienestar para tu futuro
- Cada parte de tu vida merece una mirada distinta
- 'Tu salud, tus planes, tus trayectos, las personas que amas y el lugar al que vuelves cada día no se protegen de la misma manera.'
- 'En Priority comenzamos por entender qué significa cada uno para ti. Después te ayudamos a elegir las herramientas adecuadas, a comprender cómo funcionan y a revisar si siguen respondiendo a tu vida con el paso del tiempo.'
- Poder concentrarte en lo importante
- También te orientamos sobre el uso de tu póliza, los trámites que correspondan y las decisiones de renovación.
- Darle dirección a tu futuro
- Después ponemos en claro el plazo, las aportaciones, las condiciones de la herramienta y su evolución, distinguiendo lo que ya has construido de lo que todavía es una proyección.
- Seguir tu camino con dirección
- Cuidar la continuidad de quienes amas
- Te ayudamos a definir a quién deseas proteger y a comprender si la suma asegurada y los beneficiarios siguen siendo congruentes con tu etapa de vida.
- **Lo que cambia para ti:** una preocupación importante se convierte en una protección concreta, comprensible y con un propósito claro.
- Cuidar el patrimonio que habitas
- Revisamos el inmueble, su uso y los riesgos relevantes para distinguir qué conviene proteger: edificio, contenidos, responsabilidad civil y otras coberturas cuando correspondan.
- **Lo que cambia para ti:** sabes qué parte de tu patrimonio está protegida, bajo qué condiciones y qué aspectos requieren una decisión adicional.

### Estructura
#### 1. Header / Hero
- Logotipo de Priority (versión horizontal sobre fondo oscuro, archivo priority-logo-horizontal-dark-bg.png). Alt: 'Logotipo de Priority - escudo azul con letra P blanca en el centro'. (archivo:priority-logo-horizontal-dark-bg.png)
- Claim bajo el logotipo: 'Bienestar para tu futuro' (archivo:Manual de identidad - Priority (1).pdf)
- Titular principal: 'Cada parte de tu vida merece una mirada distinta' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Subtítulo: 'Tu salud, tus planes, tus trayectos, las personas que amas y el lugar al que vuelves cada día no se protegen de la misma manera.' (archivo:Servicios Priority (1).pdf)
- Párrafo de apertura: 'En Priority comenzamos por entender qué significa cada uno para ti. Después te ayudamos a elegir las herramientas adecuadas, a comprender cómo funcionan y a revisar si siguen respondiendo a tu vida con el paso del tiempo.' (archivo:Servicios Priority (1).pdf)
#### 2. Las cinco áreas de protección
- Encabezado de sección: 'Cinco áreas de tu vida. Una conversación que comienza contigo.' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Tarjeta Salud — Título: 'Salud'. Subtítulo: 'Poder concentrarte en lo importante'. Herramienta: 'Seguro de gastos médicos mayores'. Descripción: 'Te ayudamos a comprender tu cobertura, los hospitales disponibles, el deducible y el coaseguro. También te orientamos sobre el uso de tu póliza, los trámites que correspondan y las decisiones de renovación.' Lo que cambia: 'cuando necesitas atención médica, no tienes que descifrar solo el funcionamiento de tu seguro. Tienes mayor claridad sobre qué preguntar, qué esperar y cuál es el siguiente paso.' (archivo:Servicios Priority (1).pdf)
- Tarjeta Ahorro — Título: 'Ahorro, inversión y retiro'. Subtítulo: 'Darle dirección a tu futuro'. Herramienta: 'Proyectos de ahorro, inversión y retiro, de acuerdo con tu objetivo y las soluciones disponibles para tu caso.' Descripción: 'Primero definimos para qué quieres construir ese capital. Después ponemos en claro el plazo, las aportaciones, las condiciones de la herramienta y su evolución, distinguiendo lo que ya has construido de lo que todavía es una proyección.' Lo que cambia: 'el futuro deja de ser únicamente una cifra lejana. Puedes reconocer dónde estás, cuánto has avanzado y qué es (archivo:Servicios Priority (1).pdf)
- Tarjeta Auto — Título: 'Auto'. Subtítulo: 'Seguir tu camino con dirección'. Herramienta: 'Seguro de automóvil'. Descripción: 'Revisamos que la protección tenga sentido para el uso que das a tu auto. Te explicamos sus coberturas, deducibles y asistencias, y te orientamos sobre cómo proceder ante un incidente o al llegar la renovación.' Lo que cambia: 'si un trayecto se interrumpe, sabes por dónde comenzar y quién interviene en el proceso. No partes de cero frente a una póliza que nunca habías necesitado usar.' (archivo:Servicios Priority (1).pdf)
- Tarjeta Vida — Título: 'Vida'. Subtítulo: 'Cuidar la continuidad de quienes amas'. Herramienta: 'Seguro de vida'. Descripción: 'Te ayudamos a definir a quién deseas proteger y a comprender si la suma asegurada y los beneficiarios siguen siendo congruentes con tu etapa de vida. Esa decisión también merece revisarse cuando tu familia o tus responsabilidades cambian.' Lo que cambia: 'una preocupación importante se convierte en una protección concreta, comprensible y con un propósito claro.' (archivo:Servicios Priority (1).pdf)
- Tarjeta Hogar — Título: 'Hogar'. Subtítulo: 'Cuidar el patrimonio que habitas'. Herramienta: 'Seguro de hogar y coberturas patrimoniales adecuadas para cada propiedad.' Descripción: 'Revisamos el inmueble, su uso y los riesgos relevantes para distinguir qué conviene proteger: edificio, contenidos, responsabilidad civil y otras coberturas cuando correspondan.' Lo que cambia: 'sabes qué parte de tu patrimonio está protegida, bajo qué condiciones y qué aspectos requieren una decisión adicional.' (archivo:Servicios Priority (1).pdf)
#### 3. Un acompañamiento que continúa
- Título de sección: 'Un acompañamiento que continúa' (archivo:Servicios Priority (1).pdf)
- Párrafo: 'Priority no toma las decisiones por ti ni promete que nada inesperado ocurrirá. Te aporta contexto para elegir y claridad para comprender la protección que construyes, utilizas y revisas a lo largo del tiempo.' (archivo:Servicios Priority (1).pdf)
#### 4. Formulario de captación de lead
- Titular del formulario: '¿Qué necesitas proteger, revisar o construir?' (archivo:Folleto_servicios_Priority_v1 (1).pdf)
- Subtítulo introductorio del formulario: 'Cuéntanos qué necesitas proteger, revisar o construir. Empezaremos por entender tu situación.' (archivo:Servicios Priority (1).pdf)
- Campo: Nombre completo (archivo:Priority_Brief_Landing_Page (1).pdf)
- Campo: Teléfono o correo electrónico de contacto (archivo:Priority_Brief_Landing_Page (1).pdf)
- Campo de selección de área de interés (5 opciones): Salud / Ahorro, inversión y retiro / Auto / Vida / Hogar (cliente)
- Botón de envío del formulario. (cliente)
#### 5. Footer
- Logotipo de Priority (versión adecuada al fondo del footer según el manual de identidad). (archivo:Manual de identidad - Priority (1).pdf)
- Email: raymundoprior@prioritygroup.mx (archivo:Manual de identidad - Priority (1).pdf)
- Teléfonos: 2227 65 05 27 / 2 49 44 64 (archivo:Manual de identidad - Priority (1).pdf)
- Dirección: Paseo sinfonía 1, local 2-11B, Plaza Punta, Sonata Town (archivo:Manual de identidad - Priority (1).pdf)
- Texto legal: 'Los seguros son emitidos por sus respectivas aseguradoras y se rigen por las condiciones de cada póliza. Priority te acompaña en su elección, comprensión y seguimiento, conforme al alcance del servicio acordado.' (archivo:Servicios Priority (1).pdf)
- Línea de derechos reservados. (cliente)

### Pendientes
- No pude confirmar uno de los textos exactos en lo que enviaste. ¿Me lo pasas tal cual?

## User overrides

Changes the user explicitly asked for. They win over the art direction; never "correct" them back.

- fonts: Montserrat 900 / Nunito Sans 400
- Owner answer — ¿Cuál es el objetivo principal del formulario: solo captar leads con datos de contacto, o también calificarlos por área de interés (salud, auto, hogar, etc.) desde el primer paso? → Segmentado: lo anterior más selección de área de interés (5 opciones)
- Owner answer — ¿Hay aseguradoras con relación vigente cuyo logo debe aparecer en la sección de respaldo, o se deja esa sección vacía por ahora? → NOT PROVIDED — the owner has none: do not show it and do not invent it
- Owner answer — ¿Tiene Priority un teléfono, email o URL de atención que deba aparecer en el footer, además de lo que ya está en el manual de identidad? → No, los que ya estan en el manual de identidad son todos.

## Imagery

Ilustraciones lineales de trazo fino sobre fondos planos; cuando se usan fotos, son momentos cotidianos de personas reales en entornos domésticos o de tránsito, sin poses de stock
Use real photography from images.unsplash.com relevant to the domain. Never use
emoji placeholders or plain colored divs. Every image needs a descriptive alt
attribute and an aspect-ratio class.

## Approved Image Pool

Use ONLY these stock images, plus the client photos and object photos listed in this file. Choose by description. Keep URL params as given.

Row 1 is marked HERO in the Role column: that image is reserved exclusively for the hero section and must NOT be reused in any other section.

| URL | Description | Credit | Role |
| --- | --- | --- | --- |
| https://images.unsplash.com/photo-1577896849786-738ed6c78bd3?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8NXx8ZmFtaWx5JTIwZmluYW5jaWFsJTIwcGxhbm5pbmd8ZW58MHwwfHx8MTc5MzQyMDg2OXww&ixlib=rb-4.1.0&q=80&w=1080 | family playing board games | [National Cancer Institute](https://unsplash.com/@nci?utm_source=wyrd_forge&utm_medium=referral) | HERO (exclusive) |
| https://images.unsplash.com/photo-1709216461598-018ae6307dc0?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8Nnx8ZmFtaWx5JTIwZmluYW5jaWFsJTIwcGxhbm5pbmd8ZW58MHwwfHx8MTc5MzQyMDg2OXww&ixlib=rb-4.1.0&q=80&w=1080 | a family walking on the beach at sunset | [Chris Hardy](https://unsplash.com/@chrishardyphotography?utm_source=wyrd_forge&utm_medium=referral) |  |
| https://images.unsplash.com/photo-1782231603108-b03816ecf6cd?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8NXx8aG9tZSUyMGludGVyaW9yJTIwY2FsbSUyMGxpZ2h0fGVufDB8MHx8fDE3OTM0MjA4NzB8MA&ixlib=rb-4.1.0&q=80&w=1080 | Sunlight streams through window, casting colorful reflections on dark wall | [Alin Gavriliuc](https://unsplash.com/@alingavriliuc?utm_source=wyrd_forge&utm_medium=referral) |  |
| https://images.unsplash.com/photo-1780147334098-2a8c2fdffe8b?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wxMDE3NTAzfDB8MXxzZWFyY2h8Nnx8aG9tZSUyMGludGVyaW9yJTIwY2FsbSUyMGxpZ2h0fGVufDB8MHx8fDE3OTM0MjA4NzB8MA&ixlib=rb-4.1.0&q=80&w=1080 | Sunlight illuminates a white vase on a tiled surface | [Seyed Amir Mohammad Tabatabaee](https://unsplash.com/@itsseyed?utm_source=wyrd_forge&utm_medium=referral) |  |

## Client photos

Photos the CLIENT uploaded. Their role and note are an EXPLICIT REQUEST: use each one where it says, before any stock photo and over your own preference. Show them with BrandPhoto (logos keep their real colors).
- role "hero": it IS the hero image (replaces the stock HERO).
- role "screenshot": the only images allowed inside DeviceFrame.
- role "logo": the brand logo in the header and the footer.
- role "illustration": the own artwork of the client, pattern or print: show it whole (never crop it as a photo, never recolor it, no photo treatment) and use it as a pattern, sticker or collage piece.

| URL | Role | Note | Origin |
| --- | --- | --- | --- |
| https://xqdpkdplmiajmzdqygvm.supabase.co/storage/v1/object/public/project-assets/d6585557-f6b4-4ac4-be1c-e4dcec38d2e8/8ace4a0a-priority-logo-horizontal-dark-bg.webp | general |  | CLIENTE |

## Section forms

The form each section was planned and built in (from the box in the art direction). When changing a section, keep its form unless the content changed; keep the rhythm (no more than 2 in a row).

| Section file | Planned | Built |
| --- | --- | --- |
| AcompañamientoSection.tsx | big_phrase | big_phrase |
| AreasSection.tsx | numbered_list | numbered_list |
| ContactSection.tsx | form | form |
| HeroSection.tsx | — | big_text |
