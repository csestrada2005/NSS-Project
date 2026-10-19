# QUEUE.md — Cola de Wyrd Forge

Lo que falta por hacer, en palabras simples. Claude la lee al empezar cada sesión y la actualiza al cerrar.
Regla: las sesiones existen para ACHICAR esta cola. Un hallazgo nuevo va en una sección que ya exista.

- Versión corta (rehecha 2026-10-19). El historial completo con la evidencia de cada bloque está en git:
  `git show bce1b10:QUEUE.md` (hasta 2026-10-19) y `git show c1c83b3:QUEUE.md` (hasta 2026-10-08).
- Último estado: `main` en Render (2026-10-19, `bce1b10`). Revisar con `git log` antes de confiar en un hash.
- Herramientas del agente: CodeGraph (`.codegraph/`, local), MCP de Caveman, plugin Ponytail (mapa apagado,
  `PONYTAIL_MAP=0`); `scripts/setup-agent-tools.sh` los reinstala.
- Gasto de uso (2026-10-19): una sesión por bloque (`/clear` al cerrar); consolas filtradas o guardadas como archivo, no
  pegadas completas; hook `codegraph prompt-hook` quitado (metía ~16 KB por mensaje).
- Para checar: Ctrl+F5 y confirmar que el `index-*.js` de la consola es nuevo (si no, el mundo es "no medible").

---

## 1. AHORA

- **Bloque B — App.tsx lo arma Wyrd sin IA (diseño en frío, 2026-10-19).** Aprobado: sólo proyectos NUEVOS (1A) y
  quitar sin IA los enlaces del menú/pie a una página que falló (2A). Ajustes de Samuel: providers y guardias salen
  de lo que Wyrd instaló (manifiesto de kits + infraestructura activa), no de buscar nombres; guardias como kit de
  Wyrd (RequireAuth/RequireRole) que existen por construcción; validar rutas del plan (sin duplicados, existe `/`,
  en el idioma del sitio, 404 al final con el NotFound de la plantilla; las de producto las pone Wyrd); quitar
  enlaces sólo a RUTAS, nunca a secciones (`#panes`); React.lazy por página. Página que falla tras reintentar: sin
  ruta, sin enlace, y pregunta en la cola del chat ("La página Guías no se pudo generar. ¿La intento otra vez?").
  **Pregunta abierta a Samuel:** hoy Wyrd no instala NINGÚN provider ni guardia (el carrito K5 no necesita
  provider; cuentas y RequireRole los escribe la IA desde recetas). Falta decidir si el kit de cuentas
  (AuthProvider + RequireAuth + RequireRole) entra en B o va en su propio bloque.
  **Recomendación de Claude (pendiente de ok):** A = B ahora para sitios sin cuentas y el kit de cuentas como bloque
  propio justo después; B = todo junto (bloque mucho más grande, con login y roles).
- **Estilos que se perdían al cerrar y volver a abrir — en main (`bce1b10`), ESPERA CHECK.** Causa: el normalizador
  de guardado envolvía los alias de `theme.css` (`--primary: var(--brand-primary)` → `hsl(…)`: doble hsl, el
  navegador lo descarta; sin velo ni fondos tras recargar). Ahora no los toca y, al abrir, un tema dañado se repara
  y se guarda (probado con los dos ZIP de Samuel: 15 líneas, idéntico al recién generado). **Mundo:** abrir un
  proyecto ya dañado (986f32a5 o 20c707aa) → consola `[Tema] reparado al abrir: N alias…` UNA vez y hero con velo;
  cerrar y volver a abrir → ya no sale la línea y se ve igual. STOP: sin velo tras reabrir.

## 2. En main, esperan check en vivo

- **Check con base de datos** (UNA generación con formulario + panel de cliente con citas, sin pedir testimonios):
  el aviso del búho "Tienes algo pendiente" no vuelve tras aplicar; opcional, corte a propósito al crear la base;
  `nebu-public-form-safe` en funciones de formulario; sin políticas UPDATE/DELETE del cliente; contrato código↔base
  (`[Verifier] contrato…`) incluidos parámetros de `.rpc()`; "Arreglarlo" crea la función de cancelar (N4);
  "¿Olvidaste tu contraseña?" (`nebu-password-recovery` + /reset-password); el sitio comprueba el rol en pantalla.
- **Seguridad "Ignorar"** (I1–I4, Vertigo `087ddaf3`): aplazados por Samuel.
- **Unsplash para Victor:** log de Render `[images/downloads] … usadas N`, enlaces UTM en el pie (captura), el
  contador de Downloads sube; luego responder a Victor.
- **Publicar = vista previa:** línea `[deploy] tipos (no bloquea)` en Render; republicar un proyecto viejo.
- **Galería** (3+ fotos marcadas Galería; un sitio editorial sin falsas alarmas de `grid-gap`) y **reparaciones que
  no se tiran** (un desenlace real `applied`/`not-better` en Render).
- **Fotos y mapa:** búsqueda en inglés (`[images/search] … en español` si no), hero que comparte palabra con lo
  buscado, mapa oculto sin dirección real.
- **K5 con WhatsApp real:** con número y país, "Enviar pedido" abre wa.me con el pedido armado; "no" a la pregunta
  del carrito y no vuelve a salir.
- **Paleta:** el mapeo sin IA en vivo (cuando una generación escriba `gray-*`/`blue-*`: `[Tema] colores genéricos →
  marca` o `[lint] … sin IA`); un sitio de dirección oscura conserva sus bandas oscuras.
- **D2:** una página que de verdad se caiga (aún no ocurrió): hallazgo con la ruta y reparación.

## 3. Checados (✓)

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

1. **B** (sección 1) → **C** (compilar TODO src/ + páginas huérfanas como error) → **F** (almacenamiento en memoria
   SÓLO en vista previa y copias de medición, nunca en el publicado) → **E** (contrato de a un archivo,
   descartando el que llega cortado).
2. **Resto del bloque de tiempo** (Raw Paw tardó 54 min): pasos del Implementer en paralelo cuando no dependen;
   reparaciones que editan el punto en vez de reescribir el archivo; que el plan no pida 15 recetas por archivo.
3. **Página de producto** (antes del módulo de tienda): una URL por producto, sólo productos reales, se ve bien
   con nombre + precio + foto ilustrativa sin descripción (la IA no la inventa), plantilla de Wyrd por dirección
   con los tokens del tema. Referencias: `_extraidos/centenario-duo-hub` (`/joyeria/:id`), `s-pi-cy`
   (`/producto/$handle`), `sweet-nest-core.zip` (Papachoa).
4. **Módulo de tienda y paneles:** inventario de paneles en nebu-referencias → Mercado Pago/Stripe (checkout,
   webhooks verificados, idempotencia) → módulo versionado como los kits, activado por el candado de
   infraestructura; los productos pasan a la base como única fuente; el carrito de K5 cambia sólo su destino
   (`src/data/checkout.ts` → "Pagar"); la sugerencia de base regresa apuntando al módulo.
5. **Paso VISUAL:** acomodo de 1/2/3/4… productos (2 tarjetas salieron sin centrar); bolsita en la barra de
   navegación; desplegable de variantes con el estilo del sitio; ningún panel transparente; contrastes de MonoLabel
   y del pie (créditos de Unsplash 2.67:1 y encimados en celular); fotos que no corresponden al producto; miniatura
   de la vista previa; `<div>` de SiteFactBlock dentro de `<p>`; recuadros rojos de la pantalla de generación que
   se llenan todos al terminar.
6. **Cobro — bloqueante para lanzar:** contar caché (lectura y escritura) y cobrar el brief con la generación;
   margen 0 hoy + compra de créditos ("Próximamente"; el webhook de Stripe ya existe).
7. **Bloques con diseño pendiente:** Wyrd en móvil (aviso en el Studio; ancho + `any-pointer: fine`, probar en
   iPad); "Actualizar kit" (aplicar la versión corregida a proyectos no personalizados); principios de Refero (rol
   del acento, titulares 400-500, lienzo ≠ blanco, neutros teñidos, 2 radios, un botón relleno por sección,
   composiciones); Logo (sacar colores + menú, pie, favicon); retomar la generación si se cierra la pestaña
   (`pending_generation`); kit de cuentas (si no entra en B); 50–100 variantes de diseño mostrando 2.

## 5. Notas abiertas (cortas)

- **Búho:** que la mirada siga SIEMPRE al mouse (hoy a veces no) y una animación pequeña al hacerle clic; si sale
  la caja "Falta una llave", el búho va arriba de ella; el búho tapa el inicio del texto de la tarjeta.
- **Chat:** una pregunta escrita por la IA dentro de una respuesta normal no la ve la cola de preguntas;
  `[IntentClassifier] Failed to classify: AbortError` al pulsar una sugerencia (posible envío doble).
- **Formularios:** ejemplos grises que parecen datos ("222 123 4567" → "Ej.: …"); WhatsApp con mensaje por defecto
  (`wa.me/…?text=`), decidir quién lo escribe; editor de código: "Guarda o descarta" al salir con cambios.
- **Tutorial:** los bordes punteados son datos o botones que faltan (no se ven al publicar); login y panel sólo se
  prueban en el sitio publicado; el resto del panel debe poder recorrerse en el editor.
- **Barra de páginas del preview** adivina rutas por el nombre del archivo (`derivePageEntries`): con B, leer la
  lista de rutas de Wyrd.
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

- Rediseño completo del CRM (Nebu Studio) con sus 7 `<select>` nativos; Wyrd y el CRM siguen separados.
- Dictado por micrófono en el chat.
- "Nuevo proyecto": cambiar el paso de colores por "¿Tienes archivos relevantes?" (brandbook, logo, PDF).
- Correos con la marca del sitio (confirmación, bienvenida, recuperar contraseña).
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
  ante autolesiones. Falta decidir qué se genera solo, qué revisa el agente y qué bloquea publicar.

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

## Hecho (una línea; el detalle está en git)

- 2026-10-19: estilos al reabrir (`bce1b10`) · paleta restringida sin IA (`4d8c9b0`) · avisos que no mienten
  (`59d9cfa`) · D2 páginas (`d190ec5`) · colores shadcn en el tema + moneda (`d65aa9c`) · búho arriba (`cc513da`).
- 2026-10-18: cola de preguntas (`31be989`) · K5 carrito por WhatsApp (`a092c72`, `7ad6894`) · K4/K4b productos ·
  chat sin botones (`1ac97cc`) · bloque D · Publicar = vista previa · K3b–K3d · H · galería y rejilla.
- 2026-10-16/17: candado de infraestructura · K2/K3 datos reales o pendientes · reintentos (bloque A).
- 2026-10-12/15: direcciones de arte y kits, revisión visual en el navegador, Roles, base que se termina sola,
  plan sin tope, patrones Nebu, tarjetas que sobreviven a recargar, Modo Plan.
- 2026-10-05/08: archivos y adjuntos, llaves "como Lovable", ventanas propias, preview = publicado, favicon.
- Septiembre–octubre: publicar en Vercel, agente de seguridad S1–S5, guards RLS/DDL/borrados/código de cliente.
