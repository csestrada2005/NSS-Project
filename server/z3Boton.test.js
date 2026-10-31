import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compositionMarkdown, buttonTargetSaid } from '../src/utils/briefComposition.js';

// 6D-Z/Z3 (2026-10-31): el botón principal de la portada sigue la función del negocio; la ficha, si dice a dónde va, manda.
const comp = (kind) => ({
  protagonist: { kind: 'big_text', why: '' }, signature: null, function: { kind, area: null }, later: [], sections: [], adjusted: null,
});
const button = (md) => /^- \*\*Primary button:\*\*.*$/m.exec(md)?.[0] ?? null;

test('lead_form sin WhatsApp: el botón va a #contacto y no a WhatsApp', () => {
  const b = button(compositionMarkdown(comp('lead_form'), '', { hasWhatsapp: false }));
  assert.match(b, /href="#contacto"/);
  assert.match(b, /Do NOT point it at WhatsApp/);
});

test('lead_form con número de WhatsApp: formulario primero, WhatsApp puede ser secundario', () => {
  const b = button(compositionMarkdown(comp('lead_form'), '', { hasWhatsapp: true }));
  assert.match(b, /#contacto/);
  assert.match(b, /secondary/);
  assert.doesNotMatch(b, /Do NOT/);
});

test('whatsapp_order va a WhatsApp y contact_only a la sección de contacto', () => {
  assert.match(button(compositionMarkdown(comp('whatsapp_order'))), /opens WhatsApp/);
  assert.match(button(compositionMarkdown(comp('contact_only'))), /#contacto/);
});

test('catalog no recibe regla nueva y sin composición no hay bloque', () => {
  assert.equal(button(compositionMarkdown(comp('catalog'))), null);
  assert.equal(compositionMarkdown(null), '');
});

test('si la ficha ya dice a dónde va el botón, no se añade la línea', () => {
  const sheet = '- Botón CTA primario que lleva al formulario más abajo en la página. (archivo:brief.pdf)';
  assert.equal(buttonTargetSaid(sheet), true);
  assert.equal(button(compositionMarkdown(comp('lead_form'), '', { sheetText: sheet })), null);
});

test('la ficha sin nada del botón no lo cubre; «contacta» o «directa» no cuentan como CTA', () => {
  assert.equal(buttonTargetSaid('- Tono directo y contacta con calidez.\n- Línea de derechos reservados.'), false);
  assert.ok(button(compositionMarkdown(comp('lead_form'), '', { sheetText: '- Tono directo. (cliente)' })));
});

test('el botón de envío del formulario no es el botón de la portada (ficha real de Priority)', async () => {
  const { readFileSync } = await import('node:fs');
  const { sheetMarkdown } = await import('../src/utils/sheetRefiner.js');
  const { clientSheetText } = await import('../src/utils/clientSheet.js');
  const sheet = clientSheetText(readFileSync(new URL('./fixtures/priority/DESIGN.md', import.meta.url), 'utf8'));
  assert.equal(buttonTargetSaid(sheet), false);
  assert.ok(button(compositionMarkdown(comp('lead_form'), '', { sheetText: sheet })));
  void sheetMarkdown;
});
