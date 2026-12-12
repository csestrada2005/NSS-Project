import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { siteFonts, createSiteLook, icoToPng } from './siteLook.js';
import { renderSiteMail, MAIL_DEFAULTS } from '../src/utils/siteMailTemplate.js';

test('siteFonts: lee body y h1 (con variables) y el enlace de Google Fonts', () => {
  const html = `<link href="https://fonts.googleapis.com/css2?family=Fraunces:wght@400&amp;family=Inter&display=swap" rel="stylesheet"><style>:root{--display:'Fraunces', serif}</style>`;
  const css = 'body { color: #111; font-family: "Inter", sans-serif } @media (min-width:1px){ h1, .x { font-family: var(--display) !important } }';
  const f = siteFonts([{ path: 'index.html', text: html }, { path: 'css/site.css', text: css }]);
  assert.equal(f.body, "'Inter', sans-serif");
  assert.equal(f.heading, "'Fraunces', serif");
  assert.equal(f.href, 'https://fonts.googleapis.com/css2?family=Fraunces:wght@400&family=Inter&display=swap');
});

test('siteFonts: sin CSS usa las familias del enlace; sin nada, letra base; nada raro entra al style', () => {
  assert.deepEqual(siteFonts([{ path: 'index.html', text: '<link href="https://fonts.googleapis.com/css2?family=Playfair+Display&family=Lato">' }]),
    { heading: "'Playfair Display', Georgia, serif", body: "'Lato', Arial, sans-serif", href: 'https://fonts.googleapis.com/css2?family=Playfair+Display&family=Lato' });
  assert.equal(siteFonts([]).body, 'Arial, Helvetica, sans-serif');
  const evil = siteFonts([{ path: 'a.css', text: 'body{font-family:x"><script>;}' }]);
  assert.ok(!/[<>"]/.test(evil.body));
});

test('renderSiteMail (diseño C): letra y logo del sitio, sin franja, acento en el enlace; un acento blanco cae a negro', () => {
  const look = { logo: 'https://s.x/email-logo/a.png', fonts: { heading: "'Fraunces', serif", body: "'Inter', sans-serif", href: 'https://fonts.googleapis.com/css2?family=Fraunces' } };
  const m = renderSiteMail({ event: 'form_ack', ...MAIL_DEFAULTS.form_ack, band: '#c0392b' }, { negocio: 'Luna' }, { label: 'Ver', url: 'https://x.com/' }, look);
  assert.match(m.html, /font-family:'Fraunces', serif/);
  assert.match(m.html, /font-family:'Inter', sans-serif/);
  assert.match(m.html, /<link href="https:\/\/fonts\.googleapis\.com/);
  assert.match(m.html, /<img src="https:\/\/s\.x\/email-logo\/a\.png"/);
  assert.match(m.html, /color:#c0392b/);
  assert.ok(!/<td bgcolor/.test(m.html) && m.html.includes('background:#ffffff'));   // sin franja; fondo blanco por defecto
  const w = renderSiteMail({ event: 'form_ack', ...MAIL_DEFAULTS.form_ack, band: '#ffffff' }, { negocio: 'Luna' }, { label: 'Ver', url: 'https://x.com/' }, { fonts: { body: 'x"><b>' } });
  assert.match(w.html, /color:#111111;font-size:16px;font-weight:bold/);
  assert.ok(!w.html.includes('x"><b>') && !w.html.includes('<img'));
});

// Arma un .ico de una entrada: `img` = PNG o mapa de bits (encabezado de 40 bytes + paleta + puntos + máscara).
function ico(img, w, bpp) {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head[6] = w; head[7] = w; head.writeUInt16LE(1, 10); head.writeUInt16LE(bpp, 12);
  head.writeUInt32LE(img.length, 14); head.writeUInt32LE(22, 18);
  return Buffer.concat([head, img]);
}
function dib(w, h, bpp, colors, pixelRows, maskRows) {
  const hdr = Buffer.alloc(40);
  hdr.writeUInt32LE(40, 0); hdr.writeInt32LE(w, 4); hdr.writeInt32LE(h * 2, 8); hdr.writeUInt16LE(1, 12); hdr.writeUInt16LE(bpp, 14);
  hdr.writeUInt32LE(colors.length, 32);
  const pal = Buffer.from(colors.flatMap(([r, g, b]) => [b, g, r, 0]));
  return Buffer.concat([hdr, pal, ...pixelRows.slice().reverse(), ...maskRows.slice().reverse()]);   // de abajo hacia arriba
}
const rgba = async (png) => [...(await sharp(png).ensureAlpha().raw().toBuffer())];

test('icoToPng: PNG dentro, 32 bits con alfa y 8 bits con paleta y máscara', async () => {
  const inner = await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 1 } } }).png().toBuffer();
  assert.deepEqual(await icoToPng(ico(inner, 4, 32)), inner);
  // 2x2 de 32 bits: arriba rojo y verde, abajo azul y transparente (alfa propio; la máscara se ignora)
  const px32 = [Buffer.from([0, 0, 255, 255, 0, 255, 0, 255]), Buffer.from([255, 0, 0, 255, 0, 0, 0, 0])];
  const m = [Buffer.alloc(4), Buffer.alloc(4)];
  assert.deepEqual(await rgba(await icoToPng(ico(dib(2, 2, 32, [], px32, m), 2, 32))), [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0]);
  // 2x2 de 8 bits: paleta [rojo, blanco]; la máscara marca transparente el punto de abajo a la derecha
  const px8 = [Buffer.from([0, 1, 0, 0]), Buffer.from([1, 0, 0, 0])];
  const m8 = [Buffer.from([0, 0, 0, 0]), Buffer.from([0x40, 0, 0, 0])];
  assert.deepEqual(await rgba(await icoToPng(ico(dib(2, 2, 8, [[255, 0, 0], [255, 255, 255]], px8, m8), 2, 8))), [255, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0]);
  // dañado: la entrada apunta fuera del archivo
  const broken = ico(Buffer.alloc(10), 16, 32); broken.writeUInt32LE(9999, 18);
  assert.equal(await icoToPng(broken), null);
});

test('createSiteLook: el ícono SVG o .ico del sitio se vuelve PNG y se sube; un .ico dañado deja el nombre', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>';
  const files = (icon) => ({ 'index.html': `<head><link rel="icon" href="${icon}"><style>body{font-family:Lato,sans-serif}</style></head>`, 'icon.svg': svg });
  const repo = (icon, icoBytes) => () => ({
    listSiteFiles: async () => [{ path: 'index.html', stored_in: 'files' }, { path: 'icon.svg', stored_in: 'files' }, { path: 'favicon.ico', stored_in: 'bucket' }],
    readTexts: async (_p, paths) => new Map(paths.map((x) => [x, files(icon)[x] ?? ''])),
    readBinary: async () => icoBytes,
  });
  const uploads = [];
  const upload = async (path, png) => { uploads.push({ path, png }); return `https://store.x/${path}`; };
  const a = await createSiteLook({ repo: repo('icon.svg'), upload })('p1');
  assert.match(a.logo, /^https:\/\/store\.x\/p1\/email-logo\/[0-9a-f]{16}\.png$/);
  assert.equal((await sharp(uploads[0].png).metadata()).format, 'png');
  assert.equal(a.fonts.body, 'Lato,sans-serif');
  const inner = await sharp({ create: { width: 16, height: 16, channels: 4, background: '#0a0' } }).png().toBuffer();
  const b = await createSiteLook({ repo: repo('favicon.ico', ico(inner, 16, 32)), upload })('p2');
  assert.match(b.logo, /^https:\/\/store\.x\/p2\/email-logo\/[0-9a-f]{16}\.png$/);
  assert.equal((await sharp(uploads[1].png).metadata()).height, 96);
  const c = await createSiteLook({ repo: repo('favicon.ico', Buffer.from([0, 0, 1, 0, 1, 0, 9, 9])), upload })('p3');
  assert.equal(c.logo, '');
});

test('renderSiteMail: fondo negro → textos claros y enlace legible; un enlace sin contraste cae a blanco', async () => {
  const { validateMailTemplate } = await import('../src/utils/siteMailTemplate.js');
  const v = validateMailTemplate({ event: 'form_ack', ...MAIL_DEFAULTS.form_ack, band: '#111111', bg: '#000000' });
  assert.equal(v.template.bg, '#000000');
  assert.equal(validateMailTemplate({ event: 'form_ack', ...MAIL_DEFAULTS.form_ack, bg: 'negro' }).error, 'color');
  assert.equal(validateMailTemplate({ event: 'form_ack', ...MAIL_DEFAULTS.form_ack }).template.bg, '#ffffff');
  const m = renderSiteMail(v.template, { negocio: 'Luna' }, { label: 'Ver', url: 'https://x.com/' });
  assert.match(m.html, /<body style="margin:0;padding:0;background:#000000" bgcolor="#000000">/);
  assert.match(m.html, /font-weight:400;color:#ffffff">/);
  assert.match(m.html, /color:#ffffff;font-size:16px;font-weight:bold/);   // #111111 sobre negro no se lee → blanco
  assert.match(renderSiteMail({ ...v.template, band: '#e63946' }, { negocio: 'Luna' }, { label: 'Ver', url: 'https://x.com/' }).html, /color:#e63946;font-size:16px/);
});
