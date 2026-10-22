/**
 * infraProbe.mjs — qué infraestructura CITA el clasificador real para un prompt y qué permite allowedInfra.
 * SOLO LECTURA: no escribe archivos ni toca DB/créditos de Wyrd; gasta la clave de Anthropic (ANTHROPIC_API_KEY).
 * Uso (desde la raíz del repo, p. ej. en la Shell de Render):  node scripts/infraProbe.mjs [repeticiones]
 * Una fila con "FALLÓ" es un error de la llamada (no una medición): el clasificador devuelve el valor por defecto.
 */
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const REPO = process.cwd();
let key = process.env.ANTHROPIC_API_KEY;
if (!key && fs.existsSync(path.join(REPO, '.env'))) {
  key = fs.readFileSync(path.join(REPO, '.env'), 'utf8').match(/^ANTHROPIC_API_KEY=(.*)$/m)?.[1]?.trim().replace(/^["']|["']$/g, '');
}
if (!key) { console.error('Falta ANTHROPIC_API_KEY'); process.exit(1); }

const state = { failed: false };
globalThis.__PROBE__ = {
  send: async (body, signal) => {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) state.failed = `http ${res.status}`;
    return res;
  },
};

const stub = { name: 'stub', setup(b) {
  b.onResolve({ filter: /(^|\/)PlatformService$/ }, () => ({ path: 'stub:P', namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
    contents: 'export const platformService = { callForgeChat: (b, s) => globalThis.__PROBE__.send(b, s) };',
    loader: 'js', resolveDir: REPO,
  }));
} };
const built = await esbuild.build({ entryPoints: [path.join(REPO, 'src/services/IntentClassifier.ts')], bundle: true, write: false, format: 'esm', platform: 'node', target: 'node22', logLevel: 'silent', plugins: [stub] });
const { IntentClassifier } = await import('data:text/javascript,' + encodeURIComponent(built.outputFiles[0].text));
const { allowedInfra, infraAsk } = await import(pathToFileURL(path.join(REPO, 'src/utils/infraLock.js')).href);

// Proyecto NUEVO: memoria vacía, como en un primer pedido.
const MEMORY = { project_id: 'probe', tech_stack: {}, design_tokens: {}, component_registry: [], route_map: [], database_schema: '', code_conventions: {}, last_10_actions: [], updated_at: '1970-01-01T00:00:00.000Z' };

const PROMPTS = {
  'B-pilates (el prompt del check)': 'Quiero un sitio para mi estudio de pilates en Puebla. Que los visitantes puedan reservar una clase llenando un formulario (nombre, correo, teléfono, clase, fecha y hora). Quiero un panel de administración donde vea las clientas y las reservas, y que cada clienta tenga su cuenta para ver sus propias reservas.',
  'A-fotografia (el prompt del check)': 'Quiero una página para mi estudio de fotografía en Puebla con galería, servicios y un formulario de contacto que guarde los mensajes que me manden los visitantes.',
  'control-sin-datos': 'Una landing sencilla para una panadería con galería y horario',
  'paneles-solares': 'Somos una empresa de paneles solares en Puebla. Cuenta con 20 años de experiencia. Quiero una página con servicios y galería.',
  'no-necesito-cuentas': 'Quiero una página para mi estudio con un formulario de contacto que guarde los mensajes. No necesito cuentas ni panel de clientes.',
  'no-solo-leads': 'Quiero una página para mi despacho. No solo leads, también un área de clientes donde cada cliente tenga su cuenta.',
  'B-variante-explicita': 'Quiero un sitio para mi estudio de pilates en Puebla con una base de datos. Los visitantes reservan una clase con un formulario (nombre, correo, teléfono, clase, fecha y hora) y se guarda en la base de datos. Quiero un panel de administración con login para ver las clientas y las reservas, y que cada clienta pueda iniciar sesión para ver sus propias reservas.',
};

const REPS = Number(process.argv[2] ?? 5);
for (const [id, prompt] of Object.entries(PROMPTS)) {
  console.log(`\n## ${id}`);
  for (let i = 1; i <= REPS; i++) {
    state.failed = false;
    let intent = await IntentClassifier.classify(prompt, MEMORY, []);
    let retried = '';
    if (!state.failed) {
      const first = allowedInfra({ claims: intent.infraClaims ?? [], request: prompt, files: new Map() });
      if (first.rejected.length > 0 && first.quoted.length === 0) { // el mismo reintento que hace el orquestador
        retried = ' (con reintento)';
        intent = await IntentClassifier.classify(prompt, MEMORY, []);
      }
    }
    if (state.failed) { console.log(`  ${i}. FALLÓ (${state.failed})`); continue; }
    const claims = intent.infraClaims ?? [];
    const v = allowedInfra({ claims, request: prompt, files: new Map() });
    console.log(`  ${i}. tipo=${intent.type} cita=[${claims.map((c) => c.kind).join(',')}] permitido=${[...v.allowed].join('+') || '(nada)'} modo=${v.accountsMode}`);
    const ask = infraAsk(v.rejected, v.allowed, 'es');
    if (ask) console.log(`       PREGUNTA: ${ask.text}`);
    if (retried) console.log(`       ${retried.trim()}`);
    for (const r of v.discarded) console.log(`       DESCARTADO ${r.kind} (${r.reason}): «${r.fragment}»`);
  }
}
