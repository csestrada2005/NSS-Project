import { describe, it, expect, vi, afterEach } from 'vitest';
import { platformService } from '../services/PlatformService';
import { Verifier } from '../services/Verifier';

// Raw Paw dcbe7f7d (2026-10-16): el carrito con JSX en src/lib/cart.ts tumbó la
// generación entera. F1: se renombra a .tsx sin IA. F2-A: si aun así falla, el
// resultado trae lo generado (draftFiles) para guardarlo como borrador.
const CART = "import { createContext } from 'react';\nconst CartContext = createContext(null);\n" +
  'export function CartProvider({ children }: { children: React.ReactNode }) {\n' +
  '  return <CartContext.Provider value={null}>{children}</CartContext.Provider>;\n}\n';

const ORIGINAL = new Map([['src/main.tsx', "import './lib/cart';\n"]]);

afterEach(() => vi.restoreAllMocks());

describe('verify: JSX en .ts y borrador', () => {
  it('un .ts nuevo con JSX pasa a .tsx antes de compilar, sin llamar a la IA', async () => {
    const compiled: string[][] = [];
    vi.spyOn(platformService, 'compileSrc').mockImplementation(async (files) => {
      compiled.push(Object.keys(files));
      return files['src/lib/cart.ts'] ? { error: 'Expected ">" but found "value"' } : { html: '<html></html>' };
    });
    vi.spyOn(platformService, 'typecheck').mockRejectedValue(new Error('sin typecheck en la prueba'));
    const ai = vi.spyOn(platformService, 'callForgeChat');
    const r = await Verifier.verify(new Map([['src/lib/cart.ts', CART]]), ORIGINAL);
    expect(r.success).toBe(true);
    expect(r.files.has('src/lib/cart.tsx')).toBe(true);
    expect(r.files.has('src/lib/cart.ts')).toBe(false);
    expect(compiled[0]).toContain('src/lib/cart.tsx');
    expect(ai).not.toHaveBeenCalled();
  });

  it('un .ts que YA existía no se renombra (sigue el camino normal)', async () => {
    vi.spyOn(platformService, 'compileSrc').mockResolvedValue({ html: '<html></html>' });
    vi.spyOn(platformService, 'typecheck').mockRejectedValue(new Error('x'));
    const original = new Map([...ORIGINAL, ['src/lib/cart.ts', 'export const x = 1;\n']]);
    const r = await Verifier.verify(new Map([['src/lib/cart.ts', CART]]), original);
    expect(r.files.has('src/lib/cart.ts')).toBe(true);
  });

  it('fallo definitivo: files es el original, draftFiles trae lo generado', async () => {
    vi.spyOn(platformService, 'compileSrc').mockResolvedValue({ error: 'Some other error', errorDetail: null });
    vi.spyOn(platformService, 'callForgeChat').mockRejectedValue(new Error('sin IA en la prueba'));
    const r = await Verifier.verify(new Map([['src/pages/Tienda.tsx', 'export default () => null;\n']]), ORIGINAL, undefined, undefined, 1);
    expect(r.success).toBe(false);
    expect(r.files).toBe(ORIGINAL);
    expect(r.draftFiles?.get('src/pages/Tienda.tsx')).toBe('export default () => null;\n');
  });
});
