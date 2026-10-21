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
