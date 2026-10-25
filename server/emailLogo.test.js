import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { emailLogoUrl } from './emailLogo.js';

const BASE = 'https://x.supabase.co/storage/v1/object/public/project-assets/';

async function webp(w = 400, h = 200) {
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 200, g: 30, b: 60, alpha: 1 } } }).webp().toBuffer();
}
function deps(over = {}) {
  const uploaded = [];
  return {
    uploaded,
    args: {
      projectId: 'P1', publicBase: BASE,
      upload: async (path, png) => { uploaded.push({ path, png }); return `${BASE}${path}`; },
      fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => { const b = await webp(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }),
      ...over,
    },
  };
}

test('un WebP del almacén se convierte a PNG de 96 px de alto y la plantilla usa la copia', async () => {
  const { args, uploaded } = deps();
  const url = await emailLogoUrl({ ...args, logo: `${BASE}P1/logo-abc.webp` });
  assert.equal(uploaded.length, 1);
  assert.match(uploaded[0].path, /^P1\/email-logo\/[0-9a-f]{16}\.png$/);
  assert.equal(url, `${BASE}${uploaded[0].path}`);
  const meta = await sharp(uploaded[0].png).metadata();
  assert.deepEqual([meta.format, meta.height], ['png', 96]);
});

test('el mismo logo da siempre la misma dirección (no se acumulan copias)', async () => {
  const a = deps(); const b = deps();
  const u1 = await emailLogoUrl({ ...a.args, logo: `${BASE}P1/a.webp` });
  const u2 = await emailLogoUrl({ ...b.args, logo: `${BASE}P1/a.webp` });
  assert.equal(u1, u2);
});

test('PNG/JPG, vacío, el de Nebu o una dirección ajena se dejan tal cual y no se descarga nada', async () => {
  let fetched = 0;
  const { args, uploaded } = deps({ fetchImpl: async () => { fetched += 1; throw new Error('no'); } });
  for (const logo of [`${BASE}P1/a.png`, `${BASE}P1/a.jpg`, '', 'https://wyrd.example.com/logo.png', 'https://otro.com/a.webp']) {
    assert.equal(await emailLogoUrl({ ...args, logo }), logo);
  }
  assert.deepEqual([fetched, uploaded.length], [0, 0]);
});

test('si no se puede descargar o convertir, se rechaza con LOGO_CONVERT (no se guarda un correo con un logo roto)', async () => {
  const down = deps({ fetchImpl: async () => ({ ok: false, status: 404 }) });
  await assert.rejects(emailLogoUrl({ ...down.args, logo: `${BASE}P1/a.webp` }), (e) => e.code === 'LOGO_CONVERT');
  const junk = deps({ fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('no soy una imagen').buffer }) });
  await assert.rejects(emailLogoUrl({ ...junk.args, logo: `${BASE}P1/a.webp` }), (e) => e.code === 'LOGO_CONVERT');
  assert.equal(junk.uploaded.length, 0);
});
