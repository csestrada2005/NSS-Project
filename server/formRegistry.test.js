import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectForms, siteJsonWithForms } from '../src/utils/formRegistry.js';
import { buildSiteData, SITE_JSON } from '../src/utils/siteData.js';

// 2026-10-22 — bloque D: registro de formularios en site.json (sin correos todavía).
const CONTACTO = `await supabase.from('solicitudes').insert({ nombre: v.nombre, email: v.email, mensaje: v.mensaje });`;
const RESERVA = `await supabase.rpc('crear_reserva', { _nombre: v.nombre, _email: v.email, _telefono: v.telefono, _clase: v.clase });`;

test('lead (insert directo) y reserva (función) se registran con sus campos de nombre y correo; admin/cliente/módulos no', () => {
  const forms = collectForms(new Map([
    ['src/components/ContactForm.tsx', CONTACTO],
    ['src/components/ReservaForm.tsx', RESERVA],
    ['src/pages/admin/Leads.tsx', "await supabase.from('notas').insert({ texto: t });"],
    ['src/pages/cliente/Mis.tsx', RESERVA.replace('crear_reserva', 'otra')],
    ['src/modules/accounts/X.tsx', "await supabase.from('x').insert({ a: 1 });"],
  ]));
  assert.deepEqual(forms, [
    { id: 'lead-solicitudes', tipo: 'lead', tabla: 'solicitudes', campoCorreo: 'email', campoNombre: 'nombre' },
    { id: 'reserva-crear_reserva', tipo: 'reserva', funcion: 'crear_reserva', campoCorreo: '_email', campoNombre: '_nombre' },
  ]);
});

test('una función con parámetros p_email / p_nombre también deja registrados su correo y su nombre', () => {
  const forms = collectForms(new Map([['src/components/ReservaForm.tsx', RESERVA.replace('_nombre', 'p_nombre').replace('_email', 'p_email')]]));
  assert.equal(forms[0].campoCorreo, 'p_email');
  assert.equal(forms[0].campoNombre, 'p_nombre');
});

test('el mismo formulario en dos archivos se registra una vez; un insert que no se puede leer no se inventa', () => {
  assert.equal(collectForms(new Map([['src/a.tsx', CONTACTO], ['src/b.tsx', CONTACTO]])).length, 1);
  assert.deepEqual(collectForms(new Map([['src/a.tsx', "await supabase.from('solicitudes').insert(payload);"]])), []);
});

test('site.json: se agrega `formularios`, es estable (segunda vez null), se actualiza y sin site.json no hace nada', () => {
  const site = JSON.stringify(buildSiteData({ name: 'Brisa', tagline: null, facts: null, lang: 'es' }), null, 2) + '\n';
  const files = new Map([[SITE_JSON, site], ['src/components/ContactForm.tsx', CONTACTO]]);
  const next = siteJsonWithForms(files);
  assert.equal(JSON.parse(next).formularios[0].id, 'lead-solicitudes');
  assert.equal(JSON.parse(next).name, 'Brisa', 'lo demás queda igual');
  assert.equal(siteJsonWithForms(new Map([...files, [SITE_JSON, next]])), null);
  const gone = siteJsonWithForms(new Map([[SITE_JSON, next]]));
  assert.deepEqual(JSON.parse(gone).formularios, [], 'si el formulario desaparece, el registro también');
  assert.equal(siteJsonWithForms(new Map([[SITE_JSON, site]])), null, 'sin formularios y sin campo: no se toca');
  assert.equal(siteJsonWithForms(new Map([['src/components/ContactForm.tsx', CONTACTO]])), null);
});
