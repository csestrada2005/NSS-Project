import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchUnsplash, triggerUnsplashDownloads } from './unsplash.js';

/** Build a fake Unsplash photo result. */
function photo(id, { url, alt, name, link, downloadLocation } = {}) {
  return {
    id,
    urls: { regular: url ?? `https://images.unsplash.com/photo-${id}?w=1080` },
    alt_description: alt ?? `alt for ${id}`,
    description: null,
    user: { name: name ?? `Author ${id}`, links: { html: link ?? `https://unsplash.com/@${id}` } },
    links: { download_location: downloadLocation ?? `https://api.unsplash.com/photos/${id}/download` },
  };
}

/** A fake fetch that maps each `query` param to a canned list of photos. */
function fakeFetch(byQuery) {
  return async (urlStr) => {
    const query = new URL(urlStr).searchParams.get('query');
    const results = byQuery[query] ?? [];
    return { ok: true, json: async () => ({ results }) };
  };
}

test('valid keywords → deduped by photo id, capped at 12', async () => {
  // Two keywords share photo "dup"; together they yield 3 unique photos.
  const fetchImpl = fakeFetch({
    'artisan bread': [photo('a'), photo('dup')],
    'bakery interior': [photo('dup'), photo('b')],
  });

  const { images } = await searchUnsplash({
    keywords: ['artisan bread', 'bakery interior'],
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.equal(images.length, 3, 'dup photo appears once');
  const urls = images.map((i) => i.url);
  assert.equal(new Set(urls).size, urls.length, 'no duplicate urls');
  for (const img of images) {
    assert.ok(img.url && img.description && img.author_name, 'fields populated');
    assert.ok('author_link' in img);
  }
});

test('never returns more than 12 items even with abundant results', async () => {
  // 4 keywords × 5 unique photos each = 20 unique; cap must clamp to 12.
  const mk = (prefix) => Array.from({ length: 5 }, (_, i) => photo(`${prefix}${i}`));
  const fetchImpl = fakeFetch({
    k1: mk('k1_'),
    k2: mk('k2_'),
    k3: mk('k3_'),
    k4: mk('k4_'),
  });

  const { images } = await searchUnsplash({
    keywords: ['k1', 'k2', 'k3', 'k4'],
    accessKey: 'test-key',
    fetchImpl,
    perPage: 5,
  });

  assert.equal(images.length, 12);
  assert.equal(new Set(images.map((i) => i.url)).size, 12, 'all unique after dedupe');
});

test('description falls back to keyword when alt/description are absent', async () => {
  const fetchImpl = fakeFetch({
    'pastry closeup': [
      { id: 'x', urls: { regular: 'https://images.unsplash.com/x' }, alt_description: null, description: null, user: { name: 'Jo', links: { html: 'https://unsplash.com/@jo' } } },
    ],
  });

  const { images } = await searchUnsplash({
    keywords: ['pastry closeup'],
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.equal(images[0].description, 'pastry closeup');
});

test('API down (fetch throws) → { images: [] }', async () => {
  const fetchImpl = async () => {
    throw new Error('ECONNREFUSED');
  };

  const result = await searchUnsplash({
    keywords: ['artisan bread'],
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.deepEqual(result, { images: [] });
});

test('non-2xx responses are skipped → { images: [] }', async () => {
  const fetchImpl = async () => ({ ok: false, status: 403, json: async () => ({}) });

  const result = await searchUnsplash({
    keywords: ['artisan bread'],
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.deepEqual(result, { images: [] });
});

test('missing access key → { images: [] } without any fetch', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return { ok: true, json: async () => ({ results: [] }) };
  };

  const result = await searchUnsplash({ keywords: ['bread'], accessKey: '', fetchImpl });
  assert.deepEqual(result, { images: [] });
  assert.equal(called, false, 'no request made without a key');
});

test('empty / invalid keywords → { images: [] }', async () => {
  const fetchImpl = fakeFetch({});
  assert.deepEqual(await searchUnsplash({ keywords: [], accessKey: 'k', fetchImpl }), { images: [] });
  assert.deepEqual(await searchUnsplash({ keywords: ['   ', ''], accessKey: 'k', fetchImpl }), { images: [] });
  assert.deepEqual(await searchUnsplash({ keywords: undefined, accessKey: 'k', fetchImpl }), { images: [] });
});

test('one bad keyword does not sink the others', async () => {
  const fetchImpl = async (urlStr) => {
    const query = new URL(urlStr).searchParams.get('query');
    if (query === 'broken') throw new Error('boom');
    return { ok: true, json: async () => ({ results: [photo('good')] }) };
  };

  const { images } = await searchUnsplash({
    keywords: ['broken', 'works'],
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.equal(images.length, 1);
  assert.equal(images[0].author_name, 'Author good');
});

test('author_link receives utm_source and utm_medium', async () => {
  const fetchImpl = fakeFetch({
    bread: [photo('a', { link: 'https://unsplash.com/@a' })],
  });

  const { images } = await searchUnsplash({ keywords: ['bread'], accessKey: 'test-key', fetchImpl });

  const link = new URL(images[0].author_link);
  assert.equal(link.searchParams.get('utm_source'), 'wyrd_forge');
  assert.equal(link.searchParams.get('utm_medium'), 'referral');
});

test('empty author_link stays empty, no invented URL', async () => {
  const fetchImpl = fakeFetch({
    bread: [photo('a', { link: '' })],
  });

  const { images } = await searchUnsplash({ keywords: ['bread'], accessKey: 'test-key', fetchImpl });

  assert.equal(images[0].author_link, '');
});

test('author_link with existing query params keeps them and adds utm', async () => {
  const fetchImpl = fakeFetch({
    bread: [photo('a', { link: 'https://unsplash.com/@a?ref=abc' })],
  });

  const { images } = await searchUnsplash({ keywords: ['bread'], accessKey: 'test-key', fetchImpl });

  const link = new URL(images[0].author_link);
  assert.equal(link.searchParams.get('ref'), 'abc');
  assert.equal(link.searchParams.get('utm_source'), 'wyrd_forge');
  assert.equal(link.searchParams.get('utm_medium'), 'referral');
});

test('download_location is propagated when present', async () => {
  const fetchImpl = fakeFetch({
    bread: [photo('a', { downloadLocation: 'https://api.unsplash.com/photos/a/download' })],
  });

  const { images } = await searchUnsplash({ keywords: ['bread'], accessKey: 'test-key', fetchImpl });

  assert.equal(images[0].download_location, 'https://api.unsplash.com/photos/a/download');
});

test('download_location missing → empty string, no exception', async () => {
  const fetchImpl = fakeFetch({
    bread: [
      {
        id: 'a',
        urls: { regular: 'https://images.unsplash.com/a' },
        alt_description: 'alt',
        description: null,
        user: { name: 'Jo', links: { html: 'https://unsplash.com/@jo' } },
        // no `links.download_location`, and no `links` at all
      },
    ],
  });

  const { images } = await searchUnsplash({ keywords: ['bread'], accessKey: 'test-key', fetchImpl });

  assert.equal(images[0].download_location, '');
});

test('triggerUnsplashDownloads: sends Authorization header and preserves query params as-is', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: true };
  };

  const downloadLocations = [
    'https://api.unsplash.com/photos/a/download?ixid=abc123&other=1',
  ];

  const result = await triggerUnsplashDownloads({
    downloadLocations,
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, downloadLocations[0], 'URL used exactly as given, never rebuilt');
  assert.equal(calls[0].init.headers.Authorization, 'Client-ID test-key');
  assert.ok(calls[0].init.signal, 'per-request AbortController signal is passed');
  assert.deepEqual(result, { triggered: 1, failed: 0 });
});

test('triggerUnsplashDownloads: no accessKey → zero calls', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return { ok: true };
  };

  const result = await triggerUnsplashDownloads({
    downloadLocations: ['https://api.unsplash.com/photos/a/download'],
    accessKey: '',
    fetchImpl,
  });

  assert.equal(called, false);
  assert.deepEqual(result, { triggered: 0, failed: 0 });
});

test('triggerUnsplashDownloads: empty array → zero calls', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return { ok: true };
  };

  const result = await triggerUnsplashDownloads({
    downloadLocations: [],
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.equal(called, false);
  assert.deepEqual(result, { triggered: 0, failed: 0 });
});

test('triggerUnsplashDownloads: fetch throws → does not propagate, counts as failed', async () => {
  const fetchImpl = async () => {
    throw new Error('ECONNRESET');
  };

  const result = await triggerUnsplashDownloads({
    downloadLocations: ['https://api.unsplash.com/photos/a/download'],
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.deepEqual(result, { triggered: 0, failed: 1 });
});

test('triggerUnsplashDownloads: non-2xx response → does not throw, counts as failed', async () => {
  const fetchImpl = async () => ({ ok: false, status: 500 });

  const result = await triggerUnsplashDownloads({
    downloadLocations: ['https://api.unsplash.com/photos/a/download'],
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.deepEqual(result, { triggered: 0, failed: 1 });
});

test('triggerUnsplashDownloads: counts correctly across a mix of outcomes', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('ok1')) return { ok: true };
    if (url.includes('ok2')) return { ok: true };
    if (url.includes('bad')) return { ok: false, status: 403 };
    throw new Error('boom');
  };

  const result = await triggerUnsplashDownloads({
    downloadLocations: [
      'https://api.unsplash.com/photos/ok1/download',
      'https://api.unsplash.com/photos/ok2/download',
      'https://api.unsplash.com/photos/bad/download',
      'https://api.unsplash.com/photos/throws/download',
    ],
    accessKey: 'test-key',
    fetchImpl,
  });

  assert.deepEqual(result, { triggered: 2, failed: 2 });
});

// ---------------------------------------------------------------------------
// 2026-10-08 (aprobación de Unsplash): "download" sólo por las fotos usadas.
// ---------------------------------------------------------------------------
import { usedDownloadLocations } from './unsplash.js';

const POOL = [
  { url: 'https://images.unsplash.com/photo-1501555088652-021faa106b9b?ixid=abc&ixlib=rb-4.0.3', download_location: 'https://api.unsplash.com/photos/AAA/download?ixid=abc' },
  { url: 'https://images.unsplash.com/photo-1522163182402-834f871fd851?ixid=def&ixlib=rb-4.0.3', download_location: 'https://api.unsplash.com/photos/BBB/download?ixid=def' },
  { url: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?ixid=ghi', download_location: 'https://api.unsplash.com/photos/CCC/download?ixid=ghi' },
];

test('usedDownloadLocations: sólo las fotos que aparecen en los archivos', () => {
  const files = [
    `<img src="${POOL[0].url}" alt="Montaña" />`,
    // La IA a veces escribe la URL sin parámetros o con &amp;.
    '<img src="https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=1200&amp;q=80" />',
  ];
  assert.deepEqual(usedDownloadLocations(POOL, files), [
    'https://api.unsplash.com/photos/AAA/download?ixid=abc',
    'https://api.unsplash.com/photos/CCC/download?ixid=ghi',
  ]);
});

test('usedDownloadLocations: nada usado → nada; y sólo direcciones de la API de Unsplash', () => {
  assert.deepEqual(usedDownloadLocations(POOL, ['<h1>Sin fotos</h1>']), []);
  const evil = [{ url: POOL[0].url, download_location: 'https://evil.example/steal' }];
  assert.deepEqual(usedDownloadLocations(evil, [POOL[0].url]), []);
  assert.deepEqual(usedDownloadLocations(null, null), []);
});

test('6D-5: fotos ya usadas van fuera si quedan ≥3 nuevas; si no, se completa con repetidas', async () => {
  const fetchImpl = fakeFetch({ pan: [photo('a'), photo('b'), photo('c'), photo('d')] });
  const used = new Set(['https://images.unsplash.com/photo-a']);
  const r1 = await searchUnsplash({ keywords: ['pan'], accessKey: 'k', fetchImpl, exclude: used });
  assert.deepEqual(r1.images.map((i) => i.url.split('?')[0].split('-')[1]), ['b', 'c', 'd']);
  const many = new Set(['a', 'b', 'c'].map((x) => `https://images.unsplash.com/photo-${x}`));
  const r2 = await searchUnsplash({ keywords: ['pan'], accessKey: 'k', fetchImpl, exclude: many });
  assert.equal(r2.images.length, 4, 'con <3 nuevas se permite repetir');
});

test('6D-5: la página pedida llega a Unsplash y usedPhotoBases lee los archivos', async () => {
  let page = null;
  await searchUnsplash({ keywords: ['pan'], accessKey: 'k', page: 3, fetchImpl: async (u) => { page = new URL(u).searchParams.get('page'); return { ok: true, json: async () => ({ results: [] }) }; } });
  assert.equal(page, '3');
  const { usedPhotoBases } = await import('./unsplash.js');
  assert.deepEqual([...usedPhotoBases(['<img src="https://images.unsplash.com/photo-123-ab?w=1">', 5])], ['https://images.unsplash.com/photo-123-ab']);
});
