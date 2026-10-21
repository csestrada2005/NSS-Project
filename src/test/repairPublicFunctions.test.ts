import { describe, it, expect, vi, afterEach } from 'vitest';
import { platformService } from '../services/PlatformService';
import { Verifier } from '../services/Verifier';

// 2026-10-21 — reparación con IA de una función pública grave (una llamada, sin tocar el resto de la migración).
const SQL = [
  'create table public.clientes (id uuid primary key);',
  'create table public.reservas (id uuid primary key);',
  "create function public.crear_reserva(_n text) returns void language plpgsql security definer as $$ begin execute 'x' || _n; end; $$;",
].join('\n');
const FINDINGS = [{ kind: 'fn-dynamic-sql', fn: 'crear_reserva' }];

const reply = (text: string) =>
  vi.spyOn(platformService, 'callForgeChat').mockResolvedValue({ json: async () => ({ content: [{ text }], usage: {} }) } as unknown as Response);

afterEach(() => vi.restoreAllMocks());

describe('Verifier.repairPublicFunctions', () => {
  it('devuelve el SQL corregido (sin vallas de código) y manda el problema concreto a la IA', async () => {
    const fixed = SQL.replace("execute 'x' || _n;", 'if length(_n) < 1 then raise exception \'x\'; end if;');
    const ai = reply('```sql\n' + fixed + '\n```');
    expect(await Verifier.repairPublicFunctions(SQL, FINDINGS)).toBe(fixed);
    const sent = JSON.stringify(ai.mock.calls[0][0].messages);
    expect(sent).toContain('crear_reserva');
    expect(sent).toContain('dynamic SQL');
  });

  it('rechaza una respuesta que pierde una tabla de la migración (no se reescribe lo que no es la función)', async () => {
    reply(SQL.replace('create table public.reservas (id uuid primary key);', ''));
    expect(await Verifier.repairPublicFunctions(SQL, FINDINGS)).toBeNull();
  });

  it('respuesta vacía o error de la API → null, sin lanzar', async () => {
    reply('');
    expect(await Verifier.repairPublicFunctions(SQL, FINDINGS)).toBeNull();
    vi.spyOn(platformService, 'callForgeChat').mockRejectedValue(new Error('red'));
    expect(await Verifier.repairPublicFunctions(SQL, FINDINGS)).toBeNull();
  });
});

// B-2 (2026-10-21): un estatus que la base fija (enum + default + política) se quita del formulario con la
// reparación de código que ya existe (compila antes de aceptar), y el aviso "debe ser función" sigue siendo sólo aviso.
describe('Verifier.repairContract: send-fixed-field', () => {
  const MIG = "create type public.estado_t as enum ('pendiente','confirmada');\n" +
    "create table public.reservas (id uuid primary key, nombre text not null, estado public.estado_t not null default 'pendiente');\n";
  const FORM = "import { supabase } from '@/lib/supabase';\n" +
    "export async function enviar(n: string) {\n  return supabase!.from('reservas').insert({ nombre: n, estado: 'pendiente' });\n}\n";
  const FIXED = FORM.replace(", estado: 'pendiente'", '');
  const files = () => new Map([['supabase/migrations/20261021000000_r.sql', MIG], ['src/components/F.tsx', FORM]]);

  it('la IA recibe el campo a quitar; si compila y queda limpio, after = 0', async () => {
    vi.spyOn(platformService, 'compileSrc').mockResolvedValue({ html: '<html></html>' });
    const ai = vi.spyOn(platformService, 'callForgeChat').mockResolvedValue({
      json: async () => ({ content: [{ text: `===FILE: src/components/F.tsx===\n${FIXED}===END===` }], usage: {} }),
    } as unknown as Response);
    const r = await Verifier.repairContract(files(), files(), ['src/components/F.tsx'], false);
    expect(JSON.stringify(ai.mock.calls[0][0].messages)).toContain('database fixes');
    expect(r.files.get('src/components/F.tsx')?.trim()).toBe(FIXED.trim());
    expect([r.before, r.after]).toEqual([1, 0]);
    expect(r.formIssues).toEqual([]);
  });
});

// B4 (2026-10-21): la reparación de enlaces con IA también corre en ediciones rápidas, sólo en lo que tocó el pedido.
describe('Verifier.repairLinks: onlyPaths', () => {
  const page = (to: string) => `import { Link } from 'react-router-dom';\nexport default function P() {\n  return <Link to="${to}">x</Link>;\n}\n`;
  const project = () => new Map([
    ['src/modules/manifest.json', JSON.stringify({ version: 1, modules: {} })],
    ['src/pages/Index.tsx', page('/')],
    ['src/pages/Nosotros.tsx', page('/')],
    ['src/components/A.tsx', page('/ruta-que-no-existe-a')],
    ['src/components/B.tsx', page('/ruta-que-no-existe-b')],
  ]);

  it('sin onlyPaths ve los dos enlaces rotos; con onlyPaths sólo el del archivo editado (y sólo ese viaja a la IA)', async () => {
    vi.spyOn(platformService, 'compileSrc').mockResolvedValue({ html: '<html></html>' });
    const ai = vi.spyOn(platformService, 'callForgeChat').mockResolvedValue({
      json: async () => ({ content: [{ text: '===FILE: src/components/A.tsx===\n' + page('/nosotros') + '===END===' }], usage: {} }),
    } as unknown as Response);
    const all = await Verifier.repairLinks(project(), project());
    expect(all.found).toBe(2);
    ai.mockClear();
    const only = await Verifier.repairLinks(project(), project(), undefined, '', '', ['src/components/A.tsx']);
    expect(only.found).toBe(1);
    expect(JSON.stringify(ai.mock.calls.map((c) => c[0].messages))).not.toContain('ruta-que-no-existe-b');
    expect(only.files.get('src/components/A.tsx')).toContain('/nosotros');
    // un archivo que el pedido no tocó, aunque tenga un enlace roto viejo, no cuesta llamadas
    ai.mockClear();
    const none = await Verifier.repairLinks(project(), project(), undefined, '', '', ['src/pages/Nosotros.tsx']);
    expect([none.found, ai.mock.calls.length]).toEqual([0, 0]);
  });
});

// 2026-10-21 — Pilates Brisa, 3.er intento: el formulario mandaba el id y la función sólo aceptaba los nombres. Sin IA.
import { readFileSync } from 'node:fs';
describe('Verifier.repairContract: valores del formulario', () => {
  const read = (f: string) => readFileSync(`${process.cwd()}/server/fixtures/pilates/${f}`, 'utf8');
  const FORM = 'src/components/sections/ReservationFormSection.tsx';
  const files = () => new Map([
    [FORM, read('ReservationFormSection.tsx')],
    ['src/data/clases.ts', read('clases.ts')],
    ['supabase/migrations/20261021104610_create_pilates_reservas.sql', read('20261021104610_create_pilates_reservas.sql')],
  ]);

  it('arregla el value de las opciones sin llamar a la IA', async () => {
    const ai = vi.spyOn(platformService, 'callForgeChat');
    const r = await Verifier.repairContract(files(), files(), [FORM], true);
    expect(r.files.get(FORM)).toContain('value={c.nombre}');
    expect(r.files.get(FORM)).toContain('clase: clases[0].nombre');
    expect(r.files.get(FORM)).not.toContain('value={c.id}');
    expect(ai).not.toHaveBeenCalled();
  });
});
