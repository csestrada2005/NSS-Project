import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUploads } from './pendingGeneration.js';

// Objetos visuales (2026-10-15, diseño revisado por Samuel).
const obj = (o) => ({ name: 'x', scene: '', medium: 'tell', photo_query: '', photo_match: [], ...o });

test('las fotos de la espera se validan antes de guardarse', () => {
  const ok = buildUploads({ uploads: [{ assetId: 'a1', url: 'https://cdn/x.jpg', roles: ['hero', 'nope', 'hero'], note: 'x'.repeat(400), width: 10, height: 10 }] });
  assert.deepEqual(ok.uploads[0].roles, ['hero']);
  assert.equal(ok.uploads[0].note.length, 300);
  assert.equal(buildUploads({ uploads: [{ assetId: 'a1', url: 'javascript:alert(1)' }] }).error, 'bad_uploads');
  assert.equal(buildUploads({ uploads: Array.from({ length: 61 }, (_, i) => ({ assetId: `a${i}`, url: 'https://x' })) }).error, 'bad_uploads');
});
