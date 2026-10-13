import { describe, expect, it } from 'vitest';
import { buildPatternRulesNote } from './planRules';

// Fisio Norte (2026-10-13): el Architect ordenó "patients UPDATE own
// appointments" porque no veía las reglas de los patrones.
const FISIO_PICK = [
  'supabase-react-auth-context', 'react-spa-provider-routing', 'nebu-roles-has-role', 'nebu-client-owned-rows',
  'nebu-public-form-safe', 'nebu-admin-user-management', 'saas-protected-dashboard-shell', 'react-context-rbac',
];

describe('reglas de los patrones para el Architect', () => {
  it('trae las reglas de seguridad que el plan de Fisio Norte contradijo', () => {
    const note = buildPatternRulesNote(FISIO_PICK);
    expect(note).toContain('nebu-client-owned-rows');
    expect(note).toContain('NEVER get an UPDATE/DELETE policy');
    expect(note).toContain('never a role column on profiles');
  });

  it('sólo los nebu-*: sin código ni reglas de interfaz', () => {
    const note = buildPatternRulesNote(FISIO_PICK);
    expect(note).not.toContain('supabase-react-auth-context');
    expect(note).not.toContain('create table');
    expect(note.length).toBeLessThan(6000);
  });

  it('sin patrones nebu-*, sin nota', () => {
    expect(buildPatternRulesNote([])).toBe('');
    expect(buildPatternRulesNote(['framer-motion-hero-entrance', 'no-existe'])).toBe('');
  });
});
