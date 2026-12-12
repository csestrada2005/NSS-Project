import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { siteFonts, createSiteLook } from './siteLook.js';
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
  assert.ok(!m.html.includes('bgcolor'));
  const w = renderSiteMail({ event: 'form_ack', ...MAIL_DEFAULTS.form_ack, band: '#ffffff' }, { negocio: 'Luna' }, { label: 'Ver', url: 'https://x.com/' }, { fonts: { body: 'x"><b>' } });
  assert.match(w.html, /color:#111111;font-size:16px;font-weight:bold/);
  assert.ok(!w.html.includes('x"><b>') && !w.html.includes('<img'));
});

test('createSiteLook: el ícono SVG del sitio se vuelve PNG y se sube; un .ico no se usa', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>';
  const files = (icon) => ({ 'index.html': `<head><link rel="icon" href="${icon}"><style>body{font-family:Lato,sans-serif}</style></head>`, 'icon.svg': svg });
  const repo = (icon) => () => ({
    listSiteFiles: async () => [{ path: 'index.html', stored_in: 'files' }, { path: 'icon.svg', stored_in: 'files' }, { path: 'favicon.ico', stored_in: 'bucket' }],
    readTexts: async (_p, paths) => new Map(paths.map((x) => [x, files(icon)[x] ?? ''])),
    readBinary: async () => Buffer.from('nada'),
  });
  const uploads = [];
  const upload = async (path, png) => { uploads.push({ path, png }); return `https://store.x/${path}`; };
  const a = await createSiteLook({ repo: repo('icon.svg'), upload })('p1');
  assert.match(a.logo, /^https:\/\/store\.x\/p1\/email-logo\/[0-9a-f]{16}\.png$/);
  assert.equal((await sharp(uploads[0].png).metadata()).format, 'png');
  assert.equal(a.fonts.body, 'Lato,sans-serif');
  const b = await createSiteLook({ repo: repo('favicon.ico'), upload })('p2');
  assert.equal(b.logo, '');
});
