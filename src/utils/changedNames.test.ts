import { describe, expect, it } from 'vitest';
import { userFacingPaths } from './changedNames';

// 2026-10-19 (Samuel): "Cambié 2 archivos: theme, ContactBannerSection" y "Reparé además un error
// preexistente en: src/theme.css" eran la regeneración del tema, no un cambio ni una reparación.
describe('userFacingPaths', () => {
  it('quita lo que Wyrd regenera por su cuenta', () => {
    expect(userFacingPaths([
      'src/theme.css', 'DESIGN.md', 'src/data/site.json', 'src/data/site.ts', 'src/data/catalog.ts', 'src/data/checkout.ts',
      'src/components/SiteFact.tsx', 'src/components/Cart.tsx', 'src/kits/escena/BrandPhoto.tsx', 'src/kits/manifest.json',
      'src/modules/accounts/LoginForm.tsx', 'src/modules/manifest.json',
      'src/components/sections/ContactBannerSection.tsx', 'src/data/catalog.examples.ts', 'src/index.css',
    ])).toEqual(['src/components/sections/ContactBannerSection.tsx', 'src/data/catalog.examples.ts', 'src/index.css']);
  });
});
