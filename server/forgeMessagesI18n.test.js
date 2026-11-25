import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientCodeWarnings } from '../src/utils/clientCodeGuard.js';
import {
  buildOutcomeMessage,
  ddlProposedMark,
  resolveDdlProposals,
  EXECUTABLE,
  OUTCOME_APPLIED,
  OUTCOME_FAILED,
  OUTCOME_UNVERIFIED,
  OUTCOME_SKIPPED,
} from '../src/utils/ddlProposalState.js';

// ---------------------------------------------------------------------------
// i18n de Wyrd Forge (ítem 5.4) — los avisos que el chat muestra salen en el
// idioma que eligió el usuario. Los módulos reciben `lang`; sin él conservan
// el idioma histórico (los tests de cada módulo siguen fijando ese texto).
// Lo que se protege aquí: (1) que el otro idioma exista y diga lo mismo, y
// (2) que el idioma NUNCA cambie lo que se relee del historial (las marcas).
// ---------------------------------------------------------------------------

const MIG = 'supabase/migrations/20260929120000_create_orders.sql';

test('clientCodeWarnings en inglés: credencial escrita y escritura en tabla de rol', () => {
  const findings = [
    { path: 'src/pay.ts', reason: 'hardcoded-credential', identifier: 'STRIPE_SECRET_KEY', table: null, method: null },
    { path: 'src/Admin.tsx', reason: 'role-table-write', identifier: null, table: 'user_roles', method: 'update' },
  ];
  const en = clientCodeWarnings(findings, 'en');
  assert.equal(en.length, 2);
  assert.match(en[0], /^Your site has a secret key \(STRIPE_SECRET_KEY\) written inside its code, in pay\.ts\./);
  assert.match(en[1], /^Your site lets any visitor change the permissions table "user_roles" from their browser \(in Admin\.tsx\)/);
  assert.match(clientCodeWarnings(findings)[0], /^Tu sitio tiene una clave secreta/);
});

test('buildOutcomeMessage: el idioma cambia el texto, nunca la marca que se relee', () => {
  for (const outcome of [OUTCOME_APPLIED, OUTCOME_FAILED, OUTCOME_UNVERIFIED, OUTCOME_SKIPPED]) {
    const es = buildOutcomeMessage({ outcome, paths: [MIG], tables: ['orders'], reason: 'boom' });
    const en = buildOutcomeMessage({ outcome, paths: [MIG], tables: ['orders'], reason: 'boom' }, 'en');
    const markOf = (s) => s.slice(s.lastIndexOf(' ['));
    assert.equal(markOf(en), markOf(es), `${outcome}: misma marca`);
    assert.notEqual(en, es, `${outcome}: texto distinto`);

    const proposal = { role: 'assistant', content: `Done. Modified: ${MIG}${ddlProposedMark([MIG])}` };
    const [resolved] = resolveDdlProposals([proposal, { role: 'assistant', content: en }]);
    assert.equal(resolved.outcome, outcome, `${outcome}: el veredicto en inglés se relee igual`);
    assert.notEqual(resolved.state, EXECUTABLE);
  }
  const applied = buildOutcomeMessage({ outcome: OUTCOME_APPLIED, paths: [MIG], tables: ['orders'] }, 'en');
  assert.match(applied, /^Migration applied: .*schema changed in: orders\./);
});
