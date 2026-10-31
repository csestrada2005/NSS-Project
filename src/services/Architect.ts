import { platformService } from './PlatformService';
import { SupabaseService } from './SupabaseService';
import { callWithRetry, CircuitBreaker, healthProbes, takeChaosHeader } from './forgeRetry';
import { cachedSystemBlocks, prefixHash } from './promptCache';
import { buildProjectContextPrefix, buildBlueprintBlock } from './promptRules';
import type { Intent } from './IntentClassifier';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

import { salvageSteps } from '../utils/planSalvage.js';
import { dropConfigSteps } from '../utils/configStepGuard.js';
import { declaredSectionForm, isSectionPath } from '../utils/sectionForms.js';
import { sheetChrome } from '../utils/clientSheet.js';
import { isValidRoute } from '../utils/appAssembler.js';
import { getForgeLang } from '../i18n/forge/lang';

export interface BuildStep {
  order: number;
  description: string;
  file_path: string;
  action: 'create' | 'modify' | 'delete';
  requires_steps: number[];
  /**
   * Resumen corto para el usuario, en el idioma de la interfaz (i18n, ítem
   * 5.4). Sólo se MUESTRA (tarjeta del plan, líneas de progreso): el
   * Implementer lee `description`, que sigue en inglés.
   */
  summary?: string;
  /**
   * Sólo en pasos que crean una página de src/pages/ (2026-10-20): la ruta pública
   * donde vive ("/nosotros"). Wyrd arma src/App.tsx con ella; el menú y el pie
   * enlazan a esa misma ruta.
   */
  route?: string;
  /** Todas las rutas de la página, cuando sirve varias (`/admin/clientes/nuevo` y `/admin/clientes/editar/:id`). */
  routes?: string[];
  /** Quién puede verla: abierta, panel de administración o panel de cliente. */
  access?: 'public' | 'admin' | 'cliente';
  /** Sólo en la migración de una función de formulario público: las tablas que escribe (`["clientes","reservas"]`). */
  writes?: string[];
  /** 6D-4b-2: solo en pasos de src/components/sections/: la forma de la sección (un id de la caja de formas, o «free»). */
  form?: string;
}

/** La forma de sección que declara el paso, validada (solo en archivos de sección). */
function declaredForm(step: object): Pick<BuildStep, 'form'> {
  const s = step as Record<string, unknown>;
  const form = isSectionPath(s.file_path) ? declaredSectionForm(s.form) : undefined;
  return form ? { form } : {};
}

/** Tablas que el plan dice que escribe la función de un formulario público (sólo nombres de tabla válidos). */
function declaredWrites(step: object): Pick<BuildStep, 'writes'> {
  const w = (step as Record<string, unknown>).writes;
  const tables = Array.isArray(w) ? w.filter((t): t is string => typeof t === 'string' && /^[a-z_][a-z0-9_]*$/.test(t)) : [];
  return tables.length > 0 ? { writes: [...new Set(tables)] } : {};
}

/** Lo que el plan declara sobre dónde vive una página, validado (rutas mal escritas se descartan). */
function declaredRouteFields(step: object): Pick<BuildStep, 'route' | 'routes' | 'access'> {
  const s = step as Record<string, unknown>;
  const access = s.access === 'public' || s.access === 'admin' || s.access === 'cliente' ? s.access : undefined;
  const wanted = [
    ...(typeof s.route === 'string' ? [s.route] : []),
    ...(Array.isArray(s.routes) ? s.routes.filter((r): r is string => typeof r === 'string') : []),
  ].map((r) => r.trim());
  const routes = wanted.filter((r, i) => isValidRoute(r, access ?? 'public') && wanted.indexOf(r) === i);
  return {
    ...(routes.length > 0 ? { route: routes[0], routes } : {}),
    ...(access ? { access } : {}),
  };
}

// ---------------------------------------------------------------------------
// Architect — plans implementation without writing any code
// ---------------------------------------------------------------------------

export class Architect {
  private static sanitizeJson(raw: string): string {
    // Remove raw control characters that break JSON (tabs and newlines inside string values)
    // We do a targeted approach: replace literal newlines/tabs only inside JSON string values
    let result = '';
    let inString = false;
    let escaped = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (escaped) {
        result += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        result += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        result += ch;
        continue;
      }
      if (inString && (ch === '\n' || ch === '\r')) {
        result += ' ';
        continue;
      }
      if (inString && ch === '\t') {
        result += ' ';
        continue;
      }
      result += ch;
    }
    return result;
  }

  static async plan(
    prompt: string,
    memoryFormatted: string,
    intent: Intent,
    designContext?: string,
    blueprint: string = '',
    // Grafo "importado por" calculado deterministamente por el orquestador (ver
    // src/utils/importGraph.js). Es la evidencia del ORPHAN TEST: sin él, el
    // plan sólo ve una lista de paths y decide qué es código muerto por
    // semántica del nombre. Opcional para no romper llamadas existentes.
    importedByBlock: string = '',
    isInitialBuild: boolean = false,
    signal?: AbortSignal,
    // Nota del guard estructural del initial build (src/utils/planGuard.js) para
    // el ÚNICO reintento: nombra los archivos que el plan anterior omitió. Va en
    // parámetro propio y NO concatenada al `prompt`, que es lo que dijo el
    // usuario y no debe llevar texto del sistema. Último de la lista y con
    // default vacío: ninguna llamada existente cambia.
    repairNote: string = '',
    // Migración pendiente (src/utils/migrationContext.js, 2026-10-01): si el
    // pedido toca la base, se modifica ESA en vez de crear otra. User message,
    // no system: cambia por intent y el system está cacheado.
    migrationNote: string = ''
  ): Promise<{
    steps: BuildStep[];
    /**
     * La respuesta se cortó por largo (fusible del plan sin tope, 2026-10-12):
     * `steps` son sólo los que llegaron completos. Lo que falte lo construye
     * missingModules.js después del Implementer.
     */
    truncated: boolean;
    /**
     * Paths the USER'S REQUEST named for removal — la referencia EXTERNA al
     * plan que autoriza sus deletes. El guard determinista la expande con las
     * huérfanas exclusivas pre-plan y la contrasta contra originalFiles; sin
     * ella un plan sólo puede borrar lo que ya estaba huérfano ANTES de correr.
     */
    deletionTargets: string[];
    /** Plan de objetos (2026-10-15): crudo; objectPlan.parseObjects lo limpia. */
    objects?: unknown[];
    /**
     * Por qué `steps` llegó vacío (2026-10-16): 'api' = la IA no respondió
     * (error de la llamada); 'unreadable' = respondió, pero el plan no se pudo
     * leer. El orquestador reintenta sólo el segundo, con `reason` en la nota.
     */
    failure?: { kind: 'api' | 'unreadable'; reason: string };
  }> {
    console.log('[Architect] designContext chars:', designContext?.length ?? 0, '| preview:', designContext?.slice(0, 300)); // TODO: remove after RAG verification
    // Initial build of a brand-new project: the scaffold left the layout chrome
    // in its template state ("App Name" navbar, single "Home" link, "Your
    // Company" footer). The plan MUST claim a step to brand it. This does NOT
    // apply to later edits — by then the chrome is already customized.
    // Proyecto armado por Wyrd (2026-10-20): src/App.tsx lo escribe Wyrd a partir de las páginas.
    const wyrdApp = isInitialBuild || blueprint.includes('src/modules/manifest.json');
    const wyrdAppRule = wyrdApp
      ? `

WYRD-ASSEMBLED ROUTING — MANDATORY (overrides every rule above about editing src/App.tsx):
- src/App.tsx is written by Wyrd from the page files. NEVER plan a step for src/App.tsx, and never describe routing work in another step.
- EVERY step that creates a page file under src/pages/ (not Index, not NotFound) MUST declare where that page lives, with "route" (or "routes", when one page serves several URLs) and "access":
  · "access": "public" for the open site, "admin" for the admin panel, "cliente" for the client panel.
  · Public pages: ONE lowercase segment, words separated by hyphens, no accents, in the language of the site (for example {"file_path": "src/pages/Nosotros.tsx", "access": "public", "route": "/nosotros"}). Do not add "Page" to file names or routes. src/pages/Index.tsx is always "/".
  · Panel pages go in src/pages/admin/ (admin) or src/pages/cliente/ (client panel) and their routes start with "/admin" or "/cliente", may have several segments and ":id" parameters (for example {"file_path": "src/pages/admin/ClientForm.tsx", "access": "admin", "routes": ["/admin/clientes/nuevo", "/admin/clientes/editar/:id"]}). The panel home is exactly "/admin" (or "/cliente").
- EVERY internal link (<Link to>, href, navigate()) in every page MUST use exactly the routes declared in this plan or the routes of pages that already exist (the SITE ROUTES block lists them). Never invent a route.
- Header and Footer links MUST use exactly the "route" values declared in this plan (or the routes of pages that already exist), and may only point to pages this plan creates or that already exist.
- Every page file ends with "export default <PageName>;" (Wyrd loads pages lazily).
- Accounts, login and roles are installed by Wyrd (src/modules/accounts/*, /login, /reset-password, the user_roles table and has_role()). NEVER plan steps that create them, and never create files under src/modules/ or src/contexts/AuthContext.tsx. When the site has an admin panel, its pages go in src/pages/admin/<Name>.tsx and the client panel pages in src/pages/cliente/<Name>.tsx — Wyrd mounts them under the right role guard.
- The client's own list of what they booked or requested through a site form ("Mis reservas" / "My bookings", with cancelling) is built by Wyrd automatically: do NOT plan a page for it in src/pages/cliente/. Plan client pages only for other content (profile, documents, payments, custom dashboards).`
      : '';
    // 6D-P/P1: si la ficha del cliente dice «sin menú» o «sin pie», esa obligación fija cede. Sin ficha el texto es el de siempre.
    const sheet = sheetChrome(designContext);
    const chromeLines = {
      header: sheet.noHeader
        ? '- The client sheet says the site has NO menu: do NOT plan a step for src/components/layout/Header.tsx and do not add a navigation bar.'
        : `- Your plan MUST include a step with action "modify" on src/components/layout/Header.tsx that makes the navbar reflect: (1) the brand name from the design brief, (2) nav links whose anchors/routes point ONLY to sections this same plan creates (respect the navigation contract), and (3) the primary CTA. This step is REQUIRED, not optional.`,
      footer: sheet.noFooter
        ? '- The client sheet says the site has NO footer: do NOT plan a step for src/components/layout/Footer.tsx.'
        : `- Your plan MUST ALSO include a SEPARATE step with action "modify" on src/components/layout/Footer.tsx that reflects: (1) the brand name and tagline (<SiteFact field="name" /> / "tagline"), (2) the SAME anchors/links as this plan's navigation contract (the footer nav must resolve to sections this plan creates, exactly like the header), and (3) the contact data (address, phone, email, business hours, social) with <SiteFact> — NEVER as literals. This step is REQUIRED, not optional.`,
      always: sheet.noHeader || sheet.noFooter
        ? '- Layout steps that are required (the ones not excluded above) get their own step with their own file_path and are never consolidated away.'
        : `- The Header and Footer steps are ALWAYS required in initial builds and must never be consolidated away.`,
    };
    const initialBuildRule = isInitialBuild
      ? `

INITIAL-BUILD LAYOUT RULE — MANDATORY (this is the first build of a new project):
- The project was scaffolded from a template whose src/components/layout/Header.tsx and src/components/layout/Footer.tsx still contain placeholder chrome (brand shows "App Name", a single "Home" nav link, footer says "Your Company"). Leaving them untouched ships a generic navbar.
${chromeLines.header}
${chromeLines.footer}
- Do NOT fold Header or Footer changes into another step's description — layout components get their own steps with their own file_path; a mention inside another step's description does not write the file.
${chromeLines.always}`
      : '';
    const systemPrompt = `You are a software architect for a React + TypeScript + Tailwind web builder.
Do not write any code. Return only a JSON array of BuildStep objects.
Each BuildStep must have exactly these fields:

order: number (starting at 1)
description: string (what the file will DO after the change, not what action you take. Bad: "Update Dashboard.tsx". Good: "Dashboard showing monthly revenue chart and active projects KPI cards")
file_path: string (exact path e.g. "src/components/Foo.tsx")
action: "create" | "modify" | "delete"
requires_steps: number[] (empty array if no dependencies)
summary: string (ONE short plain-language sentence, max ~12 words, telling a non-technical user what this step does — written in the USER-FACING LANGUAGE given in the user message. No code, no file paths. It is only shown to the user; description stays in English and is what gets built)

PLANNING RULES — follow these exactly:

There is NO step limit: plan EVERY file the request needs, one step per file — every page, every section, every data file, every function and migration. A file that another step imports (a page App.tsx routes to, a section Index.tsx renders) MUST have its own step; nothing is written that no step claims. Do not add files nobody asked for: the plan is complete, not padded.
SCOPE RULE — build what was asked, not what a typical site has:
- Plan the pages and sections the USER REQUEST (or a document it attaches) names, plus what they need to work (data files, routes, layout, login, migrations). Nothing else.
- Testimonials, reviews, stats/counters, gallery, team, pricing, FAQ, newsletter, blog and partner-logo sections are NEVER added on your own initiative: they need real facts (real clients, real numbers, real photos) the user has not given, and inventing them publishes fake content. Plan one only when the request asks for it.
- A vague request ("a website for my dental clinic") gets the minimal complete site: hero, what the business offers, about, contact — plus any page or panel the request names.
- EXCEPTION — when the design brief has a "## Composition" block, its Sections line IS the site: plan the hero, exactly those sections and the contact instead of the generic set above. Its "Not built here" items are never planned, and its Business function says what the site must let a visitor do.
Minimum 1 step. Never return an empty array.
One step = one file. Never put two different file paths in one step.
Each visual section of a page gets its OWN component file in src/components/sections/ (HeroSection.tsx, PricingSection.tsx, ContactSection.tsx...). NEVER bundle multiple sections into a single file (no 'LandingSections', 'MainSections', or similar catch-all files). One section = one file = one plan step. A section component should stay under ~200 lines; if it grows beyond that, split subcomponents into the same folder.
File extension: any file that contains JSX — components, pages, and React context providers/hooks that render a <X.Provider> (e.g. a cart or auth context) — MUST end in .tsx (src/lib/cart.tsx, src/context/AuthContext.tsx). Use .ts only for pure logic, types and data with no JSX.
A change confined to one file (a color, a text, a spacing) is exactly 1 step; a change that touches several files is one step per file that really changes.
New page: one step per file it needs (the page and each section component); never a step for the router (App.tsx): routes are wired automatically.
Do not create test files, story files, or documentation files unless explicitly asked.
Do not modify package.json, vite.config.ts, tsconfig.json, or any config file unless the user explicitly asks to add a dependency or change build configuration.
If the user asks to fix something, only modify files that contain the bug.
Every step description must explain what the file will contain after the change.
All description strings must be plain text only — no newlines, no backticks, no special characters.
Plans must never create a step that adds Header/Footer rendering to a page component. Chrome changes belong to Layout.tsx or the chrome components themselves.
SECTION FORMS: when the design context has a "SECTION FORMS" block, EVERY step that creates a file in src/components/sections/ carries "form": one id from that block (chosen by the SHAPE of the content that section will show: how many items, photos, comparable data, order, dates, real quotes) or "free" when none fits. Never more than 2 consecutive section steps with the same form. Without that block, omit "form".
When a step is a contact, footer, or about section (or any section that shows the address, phone, email, business hours, brand name or tagline), its description MUST explicitly state that it renders those facts with <SiteFact field="…" /> from @/components/SiteFact (older projects without that file: siteInfo from src/data/site.ts). Never plan a step that hardcodes or invents contact data, and never plan a step on src/data/site.json, src/data/site.ts or src/components/SiteFact.tsx: Wyrd generates them. A "Contact" section has no form and no migration unless the request explicitly asks for a form. Never plan a migration, Edge Function, login or payment the request does not ask for: actions like "Book", "Order" or "Get a quote" without that request link to the business contact (SiteFact whatsapp / phone / email). Never plan a testimonials, team or FAQ section unless the request gives its real content (reviews, people, answers): without it, omit the section.

DOMAIN DATA RULE — a data file is a step, not a detail:
- When a page or a section needs 3 or more items of domain data (products, menu items, testimonials, features, FAQ entries, team members, pricing plans, gallery entries, stats), the plan MUST include a step whose file_path is src/data/<domain>.ts (action "create", or "modify" when that file already exists) declaring the TYPED array — e.g. src/data/products.ts exporting a Product type and the array of 12 products.
- That data step comes BEFORE the step of the section that consumes it, and the consuming step MUST list it in requires_steps. The section's description MUST state that it imports the array from src/data/<domain>.ts and renders it by mapping over it. Never write a section description that has the section declaring its own items.
- One domain = one data file = one step (src/data/products.ts, src/data/testimonials.ts). Never bundle two domains into one data file, and never fold the data back into the section file.
- Never drop a data step whose section is in the plan: that leaves the section importing a file no step writes.
- Arrays of purely visual configuration (style variants, className maps, icon-to-color lookups) are NOT domain data: they stay inside the component and get no step of their own.
- SIZE SPLIT: a section that would project past ~200 lines because of the VOLUME of its content is the signal to split it in two steps — src/data/<domain>.ts for the data, the section for the presentation that maps over it. Splitting data out is the first cut to make, before splitting subcomponents.
- src/data/site.ts stays what it is: the single source for contact and brand facts, generated by Wyrd. Domain collections get their own file next to it, never appended to site.ts.

DATABASE / MIGRATION RULE — the folder is not a matter of taste:
- Any SQL migration step MUST have file_path exactly "supabase/migrations/<timestamp>_<what_it_does>.sql" (e.g. supabase/migrations/20240101000000_create_orders.sql). Never src/db/, never db/, never a bare migrations/ folder. That prefix is what makes the file a migration for the rest of the system; anywhere else it is an inert text file.
- PUBLIC FORMS THAT SAVE (booking, quote, enrollment, contact): if the form writes to MORE THAN ONE table, a required column points to a table visitors cannot write (for example reservas.cliente_id -> clientes), or a value must be computed by the server (total, price, discount, availability), plan ONE migration step that creates the tables AND a SECURITY DEFINER function (set search_path = public, insert-only, validates its inputs, returns only the new id), and declare in that step "writes": ["clientes", "reservas"] (the tables the function writes). The page that holds the form depends on that step (requires_steps) and calls supabase.rpc('<function>', {...}) with the function's exact parameter names; it NEVER inserts directly into those tables and never sends status/total/price (the database sets the status). The client table needs a unique key (email). A form that saves to ONE table with no required key to a protected table keeps the simple insert policy.
- LEAD TABLE (a site whose business function is lead_form): the leads table has the form's columns: nombre (text), whatsapp (text, nullable), correo (text, nullable: the email is optional unless the client sheet says otherwise), interes (text), mensaje (text, nullable), utm_source, utm_medium, utm_campaign, utm_content, referrer (text, nullable, each cut to 240 chars by the function). The allowed values of "interes" are the SAME list the form uses: write them once in src/data/leadInterests.ts (export const LEAD_INTERESTS = [...]) and copy exactly those strings into the migration's check / function. The form (funcion/LeadForm) sends exactly those parameter names to the function.
- Do not worry about the timestamp being accurate: it is rewritten client-side to the real UTC instant. Just keep the 14-digit_slug shape.
- OPTION TABLES (classes, services, categories, meeting types, branches…): when a page or form lists choices read from a table this plan creates, the SAME migration step inserts the starting rows (fixed ids, "on conflict do nothing"), using ONLY names the request or the site copy already gives — never invented prices, schedules, people or counts. Tables that hold what visitors or clients submit (bookings, messages, orders, signups) and anything private are NEVER seeded. If no names are available, create the table empty and say so in the step description.
- One migration = one step. A step that changes the database never also writes a component.

ROUTING & ENTRY-POINT RULES — critical:
- The route "/" renders src/pages/Index.tsx. This is the page the user sees first.
- When the user asks to change "the page", "home page", "landing page", "main page", "página principal", "inicio", or the main screen WITHOUT naming a new route, you MUST include a step with action "modify" on src/pages/Index.tsx. A new standalone component is NOT enough — a component that nothing renders never appears in the preview.
- If any step has action "create" for a component, you MUST also include a step with action "modify" on the file that renders it (usually src/pages/Index.tsx, or src/App.tsx for routing) that imports and uses that component. That modify step must list the create step in its requires_steps. Never leave a created component unreferenced.
- Only modify src/App.tsx routing when the user explicitly asks for a new page/route.
- PAGE IMPORT CONTRACT: any step that updates src/App.tsx routing imports page components as DEFAULT imports — its description MUST state it verbatim, e.g. "App.tsx routes /about to the About page, imported as a default import: import About from './pages/About'". Never plan a router step that uses a named import for a file under src/pages/. The counterpart rule makes every src/pages/ file end with "export default <PageName>;", so the default import is always the one that resolves.

DELETION RULES — a removal intent must actually remove the files:
- When the user asks to remove, delete, or drop a page or a section ("elimina la página Sobre Nosotros", "quita la sección de precios", "borra el blog"), unwiring it is only HALF the job. A plan that merely edits src/App.tsx and the Header leaves the page file and its section components on disk as dead code. That plan is WRONG.
- Such a plan MUST include, in addition to the "modify" steps that unwire it: (1) a step with action "delete" on the page file itself (e.g. src/pages/About.tsx), and (2) one step with action "delete" for EVERY section component that only that page used (e.g. src/components/sections/AboutHeroSection.tsx, CompanyHistorySection.tsx, TeamSection.tsx). One file = one delete step, exactly like creates.
- ORPHAN TEST — the ONLY definition of "dead code" you may act on. A file may carry action "delete" ONLY IF NO SURVIVING FILE IMPORTS IT. A surviving file is any file of the project that this same plan does not also delete. Read the answer off the IMPORT GRAPH block in the user message: the candidate is deletable only when its "imported by" list is "(nobody)", or when every importer listed is itself a delete step of THIS plan. If a single importer survives, the file is ALIVE — do not delete it, leave it untouched.
- A NAME IS NOT EVIDENCE OF PARENTHOOD. Sharing a word with the thing being removed proves nothing: src/components/sections/MenuSection.tsx is the menu SECTION of the landing page (imported by src/pages/Index.tsx) and has nothing to do with src/pages/Menu.tsx beyond the word "Menu". Deleting it because the plan removes the Menu page erases a section of the home page. The same applies to About/AboutSection, Contact/ContactSection, Services/ServicesSection and every similar pair.
- NEVER write a description like "used exclusively by the X page" unless the IMPORT GRAPH literally shows that page as the file's only importer. If the graph contradicts your intuition, the graph wins.
- If a candidate does not appear in the IMPORT GRAPH block (or no such block was provided), you CANNOT verify it: do NOT delete it. Keeping an unused component is a harmless leftover; deleting a used one breaks the pages that render it.
- ORDERING: every "delete" step must list in its requires_steps the "modify" steps that stop referencing the file (the router step, the Header/Footer nav step, the page that rendered the section). A file must never be deleted while something still imports it.
- NEVER emit action "delete" on infrastructure. These files are removed FROM, never removed: src/App.tsx, src/main.tsx, src/index.css, src/pages/Index.tsx, src/data/site.ts, anything under src/lib/, src/components/ui/ or src/components/layout/ (Layout.tsx, Header.tsx, Footer.tsx), and any config file (package.json, vite.config.ts, tailwind.config.ts, index.html, tsconfig*.json). To remove a link or a route you MODIFY these files; deleting one destroys the project.
- Deletes belong to removal intents only. A redesign, a rename, a content rewrite or a "replace X with Y" request is a "modify" — never plan a delete because a file is about to change.

DELETION TARGETS — the field that AUTHORIZES a delete:
- Alongside the steps you must report deletion_targets: the paths THE USER'S REQUEST NAMES for removal. Nothing else goes in this list.
- A path belongs in deletion_targets only if the user's own words point at that file: "elimina la página Menú" names src/pages/Menu.tsx. It does NOT name src/components/sections/MenuSection.tsx — sharing the word "Menu" is not being named, it is a coincidence of vocabulary. If the IMPORT GRAPH shows a surviving file importing the candidate, the user did not name it: leave it out.
- Do NOT list the components the target uses internally: files imported ONLY by the targets are expanded deterministically downstream, from the import graph, without your help. List the thing the user asked to remove, not its contents.
- deletion_targets is NOT the list of your delete steps and NOT the list of files you are modifying. It is the answer to one question: which files did the user ask to remove? For a request with no removal in it, deletion_targets is [].
- A delete step over a path that is neither in deletion_targets nor orphaned BEFORE this plan runs is refused downstream, whatever your steps do to unwire it first. Unwiring a file in an earlier step does not make it deletable: the check reads the project as it was before your plan.

OUTPUT FORMAT — return ONLY a valid JSON object with these keys, no markdown fences, no explanation before or after:
{"deletion_targets": ["src/pages/Menu.tsx"], "steps": [ ...the BuildStep objects... ], "objects": [ ...only when the design context has an OBJECT PLAN section, else omit... ]}${initialBuildRule}${wyrdAppRule}`;

    try {
      // CAMBIO 1 — el design brief y el blueprint viajan en el prefijo estático
      // cacheado (compartido byte-a-byte con Implementer y Verifier en esta
      // generación), no en el user message. El user message queda con lo que
      // varía por petición: memoria, request e intent. El Architect corre PRIMERO
      // en la generación, así que ESCRIBE la caché del prefijo que luego leen los
      // steps del Implementer y las reparaciones Sonnet del Verifier.
      const stablePrefix = buildProjectContextPrefix(designContext);
      // Architect is the FIRST Sonnet of the intent, so it WRITES the shared
      // cross-intent prefix cache the other lanes read. Log its fingerprint per
      // intent: same hash + cache_read=0 on the next intent ⇒ TTL expiry, not a
      // bug; different hash ⇒ the prefix mutated and the diff shows what.
      console.log(`[cache] prefix hash=${prefixHash(stablePrefix)}`);
      const blueprintBlock = buildBlueprintBlock(blueprint);
      // El grafo viaja en el user message, no en los bloques cacheados: cambia
      // con cada intent (igual que el blueprint) y el Architect corre UNA vez
      // por generación, así que cachearlo no ahorraría nada y sí ensuciaría el
      // prefijo estable que comparten Implementer y Verifier.
      const importGraphSection = importedByBlock.trim().length > 0
        ? `${importedByBlock.trim()}\n\n`
        : '';
      // La nota de reparación va en su propio bloque del user message, el
      // último antes de la instrucción final: máxima recencia, y sin tocar el
      // system, cuyos bloques están cacheados (cachedSystemBlocks) y se
      // invalidarían al mutar.
      const repairSection = repairNote.trim().length > 0
        ? `${repairNote.trim()}\n\n`
        : '';
      const migrationSection = migrationNote.trim().length > 0
        ? `${migrationNote.trim()}\n\n`
        : '';
      const userMessage =
        `${memoryFormatted}\n\n` +
        importGraphSection +
        `USER REQUEST: ${prompt}\n\n` +
        `CLASSIFIED INTENT:\n` +
        `- Type: ${intent.type}\n` +
        `- Affected files: ${intent.affected_files.join(', ') || 'to be determined'}\n` +
        `- Needs new files: ${intent.needs_new_files}\n` +
        `- Risk: ${intent.risk}\n` +
        `- Reasoning: ${intent.reasoning}\n` +
        (intent.needs_server
          ? `- Requires server-side logic: YES — ${intent.server_reason}\n` +
            `- This logic MUST live in a Supabase Edge Function under supabase/functions/<slug>/index.ts, NOT in a file under src/. The browser code may only call the function.\n`
          : '') +
        `\n` +
        migrationSection +
        repairSection +
        // i18n (ítem 5.4): el idioma del `summary` va en el user message, no en
        // el system (cacheado): así el prefijo no se parte por idioma.
        `USER-FACING LANGUAGE (only for each step's "summary"): ${getForgeLang() === 'es' ? 'Spanish' : 'English'}\n\n` +
        `Plan the implementation as a JSON array of BuildStep objects:`;

      // La llamada va aparte del análisis del plan: lo que falle aquí (red,
      // página de error no-JSON, error de la IA) tras los reintentos de
      // forgeRetry (2026-10-16, compartidos con el Implementer) es 'api', no
      // 'unreadable'.
      const breaker = new CircuitBreaker(
        healthProbes(async () => (await SupabaseService.getInstance().getAuthHeader()).Authorization)
      );
      const call = await callWithRetry({
        label: '[Architect] plan',
        breaker,
        signal,
        // Sin tope de pasos el plan puede tardar minutos: el timeout sólo corta
        // una conexión colgada.
        timeoutMs: 600_000,
        doCall: (attemptSignal) => platformService.callForgeChat({
          model: 'claude-sonnet-4-6',
          // Sin tope de pasos: el largo de la respuesta alcanza para ~60 pasos.
          max_tokens: 16000,
          // system = [ stablePrefix (reglas + brief, cacheado y estable ENTRE
          // intents), blueprintBlock (mutable, cacheado sólo dentro del intent),
          // reglas de planificación del Architect (cacheado por-lane) ]. La
          // initial-build rule es estática dentro de la generación, así que va en
          // el bloque de rol sin romper el prefijo compartido.
          system: cachedSystemBlocks(stablePrefix, blueprintBlock, systemPrompt),
          messages: [{ role: 'user', content: userMessage }],
        }, attemptSignal, takeChaosHeader()),
      });
      const retrySummary = breaker.summary();
      if (retrySummary) console.warn(`[Architect] ${retrySummary}`);
      if ('finalError' in call) {
        if (signal?.aborted || call.finalError === 'cancelled') {
          return { steps: [], truncated: false, deletionTargets: [] };
        }
        console.error('[Architect] API error:', call.finalError);
        return { steps: [], truncated: false, deletionTargets: [], failure: { kind: 'api', reason: call.finalError } };
      }
      const data = call.data;

      const text: string = data.content?.[0]?.text ?? '';
      // El plan viaja ahora como objeto {deletion_targets, steps}. El array
      // pelado se sigue aceptando: es lo que devuelven los modelos que ignoran
      // el nuevo contrato, y un plan sin targets no es un plan inválido — sólo
      // uno que únicamente podrá borrar lo que ya estaba huérfano.
      // FUSIBLE: si la respuesta se cortó por largo, el JSON está a medias y
      // no se puede parsear entero; se rescatan los pasos completos. Los
      // targets de borrado se descartan (lado seguro: sólo huérfanas pre-plan).
      const truncated = data.stop_reason === 'max_tokens';
      const { steps: rawSteps, deletionTargets, objects } = truncated
        ? { steps: salvageSteps(text) as unknown as BuildStep[], deletionTargets: [] as string[], objects: [] as unknown[] }
        : this.extractPlanPayload(text);
      const steps = rawSteps;

      if (!Array.isArray(steps)) return { steps: [], truncated: false, deletionTargets: [], failure: { kind: 'unreadable', reason: 'steps no es una lista' } };
      if (truncated) {
        console.warn(`[Architect] respuesta cortada por largo: se rescatan ${steps.length} pasos completos`);
      }

      const filteredAndMappedSteps = steps
        .filter(s => s.file_path && s.file_path.trim() !== '')
        .map(s => {
          let desc = s.description;
          if (!desc || desc.trim() === '') {
            desc = `Update ${s.file_path}`;
          }
          return {
            order: Number(s.order),
            description: String(desc),
            file_path: String(s.file_path),
            action: s.action,
            requires_steps: Array.isArray(s.requires_steps)
              ? s.requires_steps.map(Number)
              : [],
            ...(typeof s.summary === 'string' && s.summary.trim() !== ''
              ? { summary: s.summary.trim() }
              : {}),
            ...declaredRouteFields(s),
            ...declaredWrites(s),
            ...declaredForm(s),
          };
        });

      // Candado (2026-10-13): package.json lo mantiene la auditoría de
      // dependencias; vite/tsconfig sólo si el usuario los nombró.
      const { steps: guardedSteps, dropped } = dropConfigSteps(filteredAndMappedSteps, prompt, {
        siteData: blueprint.includes('src/data/site.json'),
        wyrdApp,
      });
      if (dropped.length > 0) {
        console.warn(`[Architect] pasos de configuración quitados (nadie los pidió): ${dropped.join(', ')}`);
      }

      return { steps: guardedSteps, truncated, deletionTargets, objects };
    } catch (e) {
      console.error('[Architect] Failed to plan:', e);
      return { steps: [], truncated: false, deletionTargets: [], failure: { kind: 'unreadable', reason: e instanceof Error ? e.message : String(e) } };
    }
  }

  /** Bloque JSON crudo del texto del modelo, con o sin fences. */
  private static extractJsonBlock(text: string): string {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    const body = (fenced ? fenced[1] : text).trim();
    // El objeto manda: un plan con targets es {"deletion_targets": [...],
    // "steps": [...]} y su array interno no debe confundirse con el payload.
    const objStart = body.indexOf('{');
    const arrStart = body.indexOf('[');
    if (objStart !== -1 && (arrStart === -1 || objStart < arrStart)) {
      const objEnd = body.lastIndexOf('}');
      if (objEnd > objStart) return body.slice(objStart, objEnd + 1);
    }
    if (arrStart !== -1) {
      const arrEnd = body.lastIndexOf(']');
      if (arrEnd > arrStart) return body.slice(arrStart, arrEnd + 1);
    }
    return body;
  }

  /**
   * Steps + deletion_targets del texto del modelo. Acepta las dos formas: el
   * objeto {deletion_targets, steps} del contrato actual y el array pelado de
   * BuildSteps (contrato anterior). Sin targets la lista queda vacía, que es el
   * lado seguro: el guard sólo dejará pasar deletes ya huérfanos pre-plan.
   */
  private static extractPlanPayload(
    text: string
  ): { steps: BuildStep[]; deletionTargets: string[]; objects: unknown[] } {
    const parsed = JSON.parse(this.sanitizeJson(this.extractJsonBlock(text)));

    if (Array.isArray(parsed)) {
      return { steps: parsed as BuildStep[], deletionTargets: [], objects: [] };
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as { steps?: unknown; deletion_targets?: unknown; objects?: unknown };
      const steps = Array.isArray(obj.steps) ? (obj.steps as BuildStep[]) : [];
      const targets = Array.isArray(obj.deletion_targets)
        ? obj.deletion_targets
            .filter((t): t is string => typeof t === 'string')
            .map(t => t.trim())
            .filter(t => t.length > 0)
        : [];
      return { steps, deletionTargets: [...new Set(targets)], objects: Array.isArray(obj.objects) ? obj.objects : [] };
    }
    return { steps: [], deletionTargets: [], objects: [] };
  }
}
