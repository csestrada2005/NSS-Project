import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { assetStoragePath, faviconSizes, isSafeSvg, processFavicon, processUpload, MAX_IMAGE_BYTES } from './assets.js';

const jpeg = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 120, b: 40 } } }).jpeg({ quality: 92 }).toBuffer();

test('JPG grande → WebP de máximo 2560 px', async () => {
  const out = await processUpload({ name: 'Hero Foto.JPG', type: 'image/jpeg', buffer: await jpeg(4000, 3000) });
  assert.equal(out.mime, 'image/webp');
  assert.equal(out.ext, 'webp');
  assert.equal(out.width, 2560);
  assert.equal(out.height, 1920);
  assert.equal((await sharp(out.buffer).metadata()).format, 'webp');
});

test('PNG chico → WebP sin agrandar', async () => {
  const png = await sharp({ create: { width: 300, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();
  const out = await processUpload({ name: 'logo.png', type: 'image/png', buffer: png });
  assert.deepEqual([out.mime, out.width, out.height], ['image/webp', 300, 200]);
});

test('SVG seguro se guarda tal cual; con scripts se rechaza', async () => {
  const ok = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="4"/></svg>');
  assert.equal((await processUpload({ name: 'i.svg', type: 'image/svg+xml', buffer: ok })).buffer, ok);
  assert.equal(isSafeSvg('<svg onload="alert(1)"></svg>'), false);
  await assert.rejects(processUpload({ name: 'x.svg', type: 'image/svg+xml', buffer: Buffer.from('<svg><script>x</script></svg>') }), /scripts/);
});

test('PDF válido; formatos y tamaños fuera de regla se rechazan', async () => {
  const pdf = Buffer.from('%PDF-1.7\n...');
  assert.equal((await processUpload({ name: 'menu.pdf', type: 'application/pdf', buffer: pdf })).kind, 'document');
  await assert.rejects(processUpload({ name: 'fake.pdf', type: 'application/pdf', buffer: Buffer.from('hola') }), /no es un PDF/);
  await assert.rejects(processUpload({ name: 'big.jpg', type: 'image/jpeg', buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1) }), /10 MB/);
});

test('clip «acepta todo»: archivos del sitio entran tal cual como kind file; lo demás se rechaza con motivo', async () => {
  const b = Buffer.from('x');
  const ico = await processUpload({ name: 'favicon.ico', type: 'image/vnd.microsoft.icon', buffer: b });
  assert.deepEqual([ico.kind, ico.mime, ico.ext, ico.buffer], ['file', 'image/x-icon', 'ico', b]);
  assert.equal((await processUpload({ name: 'site.webmanifest', type: '', buffer: b })).mime, 'application/manifest+json');
  assert.equal((await processUpload({ name: 'a.gif', type: 'image/gif', buffer: Buffer.from('GIF89a') })).kind, 'file');
  assert.equal((await processUpload({ name: 'Fuente.WOFF2', type: 'font/woff2', buffer: b })).ext, 'woff2');
  await assert.rejects(processUpload({ name: 'sitio.zip', type: 'application/zip', buffer: b }), /\.zip todavía no/);
  await assert.rejects(processUpload({ name: 'otra.html', type: 'text/html', buffer: b }), /Reemplazar diseño/);
  await assert.rejects(processUpload({ name: 'logo.psd', type: '', buffer: b }), /no puede usar «logo\.psd»/);
  await assert.rejects(processUpload({ name: 'x.exe', type: '', buffer: b }), /no puede usar/);
  await assert.rejects(processUpload({ name: '.env', type: '', buffer: b }), /no puede usar/);
  await assert.rejects(processUpload({ name: 'LICENSE', type: '', buffer: b }), /no puede usar/);
  await assert.rejects(processUpload({ name: 'x.svg', type: '', buffer: Buffer.from('<svg onload="x()"></svg>') }), /scripts/);
  await assert.rejects(processUpload({ name: 'v.mp4', type: 'video/mp4', buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1) }), /10 MB/);
});

test('CLIP2: raw (sacado de un zip) no convierte fotos ni PDFs: van como kind file', async () => {
  const png = await processUpload({ name: 'assets/img/icono-192.png', type: 'image/png', buffer: Buffer.from('x'), raw: true });
  assert.deepEqual([png.kind, png.mime, png.ext], ['file', 'image/png', 'png']);
  assert.equal((await processUpload({ name: 'docs/menu.pdf', type: 'application/pdf', buffer: Buffer.from('%PDF-1.4'), raw: true })).kind, 'file');
  await assert.rejects(processUpload({ name: 'a/otra.html', type: '', buffer: Buffer.from('x'), raw: true }), /Reemplazar diseño/);
});

test('kind file vive en el almacén privado', async () => {
  const { bucketFor, DOCUMENT_BUCKET } = await import('./assets.js');
  assert.equal(bucketFor({ kind: 'file', public_url: '' }), DOCUMENT_BUCKET);
});

test('la ruta del archivo es segura y legible', () => {
  const p = assetStoragePath('087ddaf3', 'Foto del Equipo (Final)!.JPG', 'webp');
  assert.match(p, /^087ddaf3\/[0-9a-f]{8}-foto-del-equipo-final\.webp$/);
});

// Favicon (bloque 2): PNG maestro cuadrado de 512 px, encajado sin recortar.
test('favicon: imagen alargada se encaja sin recortar, con fondo transparente', async () => {
  const out = await processFavicon({ name: 'logo.jpg', type: 'image/jpeg', buffer: await jpeg(1000, 250) });
  assert.deepEqual([out.kind, out.mime, out.width, out.height], ['favicon', 'image/png', 512, 512]);
  const { data, info } = await sharp(out.buffer).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height, info.channels], [512, 512, 4]);
  const alphaAt = (x, y) => data[(y * 512 + x) * 4 + 3];
  assert.equal(alphaAt(256, 5), 0, 'franja de arriba transparente (no se estiró ni recortó)');
  assert.equal(alphaAt(256, 256), 255, 'el centro es la imagen');
  assert.equal(alphaAt(5, 256), 255, 'a lo ancho llena el cuadro: no se recortó el logo');
});

test('favicon: SVG seguro se convierte a PNG; con scripts, PDF o enorme se rechaza', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');
  const out = await processFavicon({ name: 'i.svg', type: 'image/svg+xml', buffer: svg });
  assert.equal((await sharp(out.buffer).metadata()).format, 'png');
  await assert.rejects(processFavicon({ name: 'x.svg', type: 'image/svg+xml', buffer: Buffer.from('<svg><script>x</script></svg>') }), /scripts/);
  await assert.rejects(processFavicon({ name: 'a.pdf', type: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }), /formato no permitido/);
  await assert.rejects(processFavicon({ name: 'big.png', type: 'image/png', buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1) }), /10 MB/);
});

test('favicon: del maestro salen los PNG de 32 y 180 px', async () => {
  const { buffer } = await processFavicon({ name: 'l.png', type: 'image/png', buffer: await jpeg(600, 600) });
  const { png32, png180 } = await faviconSizes(buffer);
  const [m32, m180] = await Promise.all([sharp(png32).metadata(), sharp(png180).metadata()]);
  assert.deepEqual([m32.format, m32.width, m32.height], ['png', 32, 32]);
  assert.deepEqual([m180.format, m180.width, m180.height], ['png', 180, 180]);
});

// Documentos privados (2026-10-08): sin dirección pública = almacén privado.
test('documento sin dirección pública vive en el almacén privado; fotos y documentos públicos en el público', async () => {
  const { isPrivateDocument, bucketFor, DOCUMENT_BUCKET, ASSET_BUCKET } = await import('./assets.js');
  assert.equal(isPrivateDocument({ kind: 'document', public_url: '' }), true);
  assert.equal(isPrivateDocument({ kind: 'document', public_url: null }), true);
  assert.equal(isPrivateDocument({ kind: 'document', public_url: 'https://x/menu.pdf' }), false);
  assert.equal(isPrivateDocument({ kind: 'image', public_url: '' }), false);
  assert.equal(bucketFor({ kind: 'document', public_url: '' }), DOCUMENT_BUCKET);
  assert.equal(bucketFor({ kind: 'document', public_url: 'https://x/menu.pdf' }), ASSET_BUCKET);
  assert.equal(bucketFor({ kind: 'image', public_url: 'https://x/a.webp' }), ASSET_BUCKET);
  assert.notEqual(DOCUMENT_BUCKET, ASSET_BUCKET);
});

// Lecturas guardadas (2026-10-08).
test('la lectura guardada vive en una carpeta por proyecto y se valida', async () => {
  const { readingPath, readingFolder, isValidReading, MAX_READING_CHARS } = await import('./assets.js');
  assert.equal(readingPath('p1', 'a1'), 'readings/p1/a1.json');
  assert.ok(readingPath('p1', 'a1').startsWith(readingFolder('p1') + '/'));
  assert.equal(isValidReading({ text: 'Concha | $25', truncated: false }), true);
  assert.equal(isValidReading({ text: 'x' }), true);
  assert.equal(isValidReading({ text: '   ' }), false);
  assert.equal(isValidReading({ text: 'x'.repeat(MAX_READING_CHARS + 1) }), false);
  assert.equal(isValidReading({ text: 'x', truncated: 'sí' }), false);
  assert.equal(isValidReading(null), false);
});

test('CLIP3: Word, Excel y CSV entran como documento privado (por la extensión); .doc/.xls viejos se rechazan con su motivo', async () => {
  const pk = Buffer.concat([Buffer.from('PK'), Buffer.alloc(10)]);
  const docx = await processUpload({ name: 'Menú.DOCX', type: '', buffer: pk });
  assert.deepEqual([docx.kind, docx.ext, docx.mime], ['document', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
  assert.equal((await processUpload({ name: 'p.xlsx', type: 'application/octet-stream', buffer: pk })).kind, 'document');
  assert.equal((await processUpload({ name: 'p.csv', type: 'text/csv', buffer: Buffer.from('a,b') })).mime, 'text/csv');
  await assert.rejects(processUpload({ name: 'falso.docx', type: '', buffer: Buffer.from('hola') }), (e) => e.code === 'BAD_TYPE');
  await assert.rejects(processUpload({ name: 'bin.csv', type: '', buffer: Buffer.from([0x61, 0, 0x62]) }), (e) => e.code === 'BAD_TYPE');
  for (const name of ['viejo.doc', 'viejo.XLS']) await assert.rejects(processUpload({ name, type: '', buffer: pk }), (e) => e.code === 'OLD_OFFICE' && /\.docx, \.xlsx o PDF/.test(e.message));
});
