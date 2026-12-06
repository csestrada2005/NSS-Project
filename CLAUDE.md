# CLAUDE.md — Wyrd Forge (NSS-Project)

Este archivo lo lee Claude Code al inicio de cada sesión. Es la fuente de verdad del protocolo.
La cola de trabajo vive en `QUEUE.md` (raíz del repo). Léela al empezar y actualízala al cerrar.

## Qué es esto
Wyrd Forge: editor web con IA en el navegador. El usuario sube su sitio terminado en un .zip y lo edita por chat (retoques, base de datos, cuentas, cobros, IA del sitio); Wyrd lo sirve en vista previa y lo publica en Cloudflare (Worker `wyrd-sitios` + R2; publicar exige dominio). Vercel se canceló en CF4 (2026-12-06).
El camino viejo «generar un sitio desde un prompt» se retiró en W1 (2026-11-26): su código vive en la etiqueta `generador-final` de GitHub; los proyectos generados siguen en la base y se muestran «archivados».
Stack: React/TS (Vite), Express (`server.js` en raíz), Supabase. Deploy en Render.
El monorepo también contiene Nebu Studio (CRM, asistente Novy vía `/api/chat`). Deben seguir arquitectónicamente separados.

## Reglas de comunicación (permanentes)
- Tengo conocimiento técnico bajo. Toda explicación técnica lleva primero una versión simple: qué cambia y por qué.
- Toda decisión se presenta con opciones con nombre, el costo real de cada una en lo que ve el usuario final, y una recomendación explícita.
- Nunca presentar decisiones en términos puramente técnicos.
- Idioma: español.

## Protocolo de sesión — "1 sesión = 1 cirugía completa"
1. **Diseño en frío** primero dime lo que se va a hacer en términos simples y luego después de mi ok, actuas.
2. **Mundos pre-registrados** antes de cada ejecución, incluidos los mundos de fallo. Deben reflejar el estado REAL de los fixtures (con sus residuos conocidos), no uno idealizado.
3. **Bloques atómicos**: un bloque/PR a la vez, re-verificación antes de abrir el siguiente.
4. **CHECKS CON AGENTE EN RENDER**: una vez hechas las modificaciones, subidas a `main` y desplegadas, el agente corre los mundos pre-registrados en el sitio deployed (navegador), y comparamos mundos pre-registrados vs lo que en verdad pasó.
   - Antes de medir, confirmar que el `index-*.js` es el nuevo; si no, el mundo es «no medible».
   - Es la base real: el agente solo toca datos de prueba (los marcados como tal), nunca crea, edita ni borra datos de clientes, y se detiene antes de cualquier acción destructiva o que gaste dinero.
   - Lo que es de juicio (si se ve bien, si es cómodo) y lo que Samuel pida lo revisa Samuel.
   - **Pendiente de migrar a localhost con base de pruebas separada (opción A)**: cuando el producto esté al 100% y limpio para arrancar, este punto cambia a localhost + base de pruebas, y Render queda solo para un check corto del deploy. Ver `QUEUE.md`.
5. **STOP ante cualquier mundo inesperado.** Sin remediación en caliente, sin hotfixes. Devolver el control.
6. **Evidencia cruda antes de interpretación.** Mostrar la salida literal del terminal y SEPARADA de tu lectura de ella.
7. Si la evidencia contradice la premisa del brief, reencuadra la sesión sin pedir permiso, y dilo explícitamente.
8. **Cierre**: actualizar `QUEUE.md`, declarar qué evidencia se borró en la higiene, y dejar un resumen de cierre.
9. Sin banderas nuevas, salvo que el brief lo pida (solo para cosas que gastan dinero o abren una puerta pública).

## Límites duros
- **DDL destructivo**: exige frase de confirmación tecleada por Samuel. El SQL no se muestra hasta que llegue la frase.
- Cada query declara explícitamente contra qué base de datos corre (DB principal de Wyrd vs Supabase del fixture).
- Antes de consultar una tabla no verificada en la sesión: `information_schema.columns`.
- Dyad: `src/pro` es licencia FSL, **NO LEER**. El resto es Apache 2.0.
- NO escribir el literal `exec_sql` en ningún `.ts/.tsx` de `src/`, ni en comentarios (`mainProjectExecSql.test.js` rompe `npm test`).
- Nunca pegar secretos ni prefijos de tokens en archivos, commits ni chat.
- **Cookies:** Wyrd nunca pone cookies con `Domain=` (ni de la app ni de `PREVIEW_HOST`). La sesión vive en localStorage y las vistas previas jamás reciben `Set-Cookie`.

## Comandos
- Tests server: `node --test "server/*.test.js"` · UI: `npx vitest` · todo: `npm test`
- Build: `npx tsc -b --force` (NUNCA `tsc --noEmit`: sale 0 sin compilar en esta config)
- Si `node_modules/@esbuild/` está vacío: `npm install` de nuevo.

## Tablas clave (DB principal)
`forge_files`, `forge_intent_log`, `forge_project_memory`, `forge_projects`, `forge_chat_messages`, `forge_snapshots`, `forge_credit_wallets`, `forge_credit_transactions`. Función `deduct_credits` (sólo service_role).
`forge_intent_log` no tiene DDL en el repo: su forma vive sólo en la DB. `forge_project_memory`, `forge_patterns` y `forge_lint_runs` ya no las escribe nadie (eran del generador; las tablas y sus filas se quedan).

## Dónde viven las rutas (B5, mudanza terminada 2026-11-24)
Rutas movidas de `server.js` a `server/routes/` con `register<Grupo>(app, deps)` (texto original, sin cambiar lógica; lo compartido entra por `deps`):
- `dominios.js` — /api/domains (Cloudflare). `creditos.js` — /api/credits. `correo.js` — /api/email y /api/projects/:id/email. `publico.js` — /api/public (sin sesión, antes de requireAuth). `utilidades.js` — errores del navegador, proxy y estado de servicios. `google.js` — Google por persona (`registerGoogleCallback` antes de requireAuth, `registerGoogle` después). `proyectoAcceso.js` — destino del formulario, roles del sitio y secretos. `proyectoArchivos.js` — archivos del sitio (assets y favicon). `proyectoSeguridad.js` — seguridad ignorada y security-check. `proyectoCiclo.js` — borrar proyecto, Edge Functions, logs y uso. `analiticas.js` — visitas y Lighthouse de sitios importados (dueño o equipo) y /api/analytics/sites (resumen, solo admin). `deploy.js` — publicar (sitio importado) y estado; publicar un generado da 410. `db.js` — /api/db (crear, reparar, credenciales, SQL, estructura, filas, resumen; `DELETE /api/projects/:id` sigue en `server.js`). `crm.js` — /api/crm (juntas, conectores, cobros, propuestas; `/api/deals/*` viejo sigue en `server.js`). `admin.js` — /api/admin (roles, equipo, errores, reasignar, invitar, analista, alertas, bases huérfanas); «Ver como» sigue en `server.js`.
- En `server.js` se quedan a propósito: el chat de Novy (`/api/chat`), la regla que contesta 410 a las rutas del generador retirado (W1b), «Ver como» (`/api/impersonate*`, se retira aparte), `/api/deals/*` viejo (decisión pendiente C3), salud, proxy de archivos y los `app.use` del arranque. Los módulos `register*` anteriores (staticEdit, siteVersions…) siguen en `server/`.
- Antes y después de mudar rutas: `node scripts/listRoutes.mjs --check scripts/routes.reference.txt` (IDÉNTICA o EQUIVALENTE) y `npm test`. Para comprobar nombres no definidos en un módulo nuevo, usar ESLint con la regla `no-undef` (el ESLint del repo sólo revisa .ts/.tsx).

## Herramientas del agente

Cuatro herramientas se instalan solas al arrancar la sesión, vía el hook `SessionStart` en `.claude/settings.json`, que corre `scripts/setup-agent-tools.sh`. Si alguna falla al arrancar, es ese script el que hay que revisar — no reinstales nada a mano dentro de una sesión normal.

graphify y CodeGraph **no son la misma herramienta ni una reemplaza a la otra** — hacen trabajos distintos y complementarios. Úsalas así:

### graphify
Grafo de conocimiento de todo el proyecto: arquitectura general, comunidades de archivos, nodos centrales (*god nodes*), relaciones entre módulos. Vive en `graphify-out/`.
- Para preguntas sobre arquitectura general o cómo se relacionan módulos completos: `graphify query "<pregunta>"` (cuando exista `graphify-out/graph.json`). `graphify path "<A>" "<B>"` para relaciones entre dos piezas, `graphify explain "<concepto>"` para conceptos puntuales. Devuelven un subgrafo acotado, más manejable que `GRAPH_REPORT.md` o `grep` crudo.
- Si existe `graphify-out/wiki/index.md`, úsalo para navegación general antes de explorar código fuente directamente.
- `graphify-out/GRAPH_REPORT.md` sólo para revisión arquitectónica amplia, o cuando `query`/`path`/`explain` no alcancen.
- Tras modificar código: `graphify update .` (basado en AST, sin costo de API).

### CodeGraph
Localización puntual de símbolos y call paths — dónde vive algo y qué lo llama, incluyendo dispatch dinámico que `grep` no puede seguir. Vive en `.codegraph/`, corre como servidor MCP.
- Para "¿dónde está X?" o "¿qué llama a Y?": usa la tool MCP `codegraph_explore` ANTES de `grep`/`find`/leer archivos a ciegas. Si no está cargada, cárgala por nombre vía tool search.
- Desde shell: `codegraph explore "<símbolos o pregunta>"` da el mismo resultado.
- Si no existe `.codegraph/`, sáltatelo por completo — indexar es decisión del usuario.

**Regla corta para decidir cuál usar:** si la pregunta es "¿cómo está armado esto en general?" → graphify. Si es "¿dónde está esta función exacta y quién la llama?" → CodeGraph.

### Caveman
Comprime lo que el agente lee (logs, diffs, salida de tests, resultados de búsqueda) antes de que llegue al modelo — ahorro de tokens, no cambia el comportamiento del agente. Corre como proxy local vía hook, sin intervención manual.
- Nunca acorta código, nunca parafrasea un mensaje de error, y vuelve a oraciones completas ante cualquier advertencia de seguridad o confirmación irreversible — esto es compatible con la regla de "frase de confirmación tecleada antes de DDL destructivo" de este archivo, pero no la reemplaza: la frase tecleada sigue siendo obligatoria.
- `caveman stats` para ver cuánto está ahorrando en la sesión. No requiere que nadie lo invoque a mano.

### UI/UX Pro Max
Capa de conocimiento de diseño (estilos, paletas, patrones, componentes) para React/Tailwind/shadcn. Vive en `.claude/skills/ui-ux-pro-max/`, se activa solo cuando el trabajo es de UI/UX (nuevas pantallas, componentes visuales, revisión de diseño) — no interfiere con el resto de las reglas de este archivo.