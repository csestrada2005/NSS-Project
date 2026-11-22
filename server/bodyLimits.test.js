import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { limitFor, jsonBody } from './bodyLimits.js';

test('límites por ruta', () => {
  assert.equal(limitFor('/api/chat'), '1mb');
  assert.equal(limitFor('/api/projects/abc/static-import/files'), '14mb');
  assert.equal(limitFor('/api/projects/abc/static-replace/files'), '14mb');
  assert.equal(limitFor('/api/projects/abc/assets'), '28mb');
  assert.equal(limitFor('/api/projects/abc/assets/xyz'), '1mb');
  assert.equal(limitFor('/api/public/site/abc/upload'), '4300kb');
  assert.equal(limitFor('/api/compile'), '10mb');
  assert.equal(limitFor('/api/client-error'), '2kb');
});

test('5 MB a /api/chat se rechaza (413) y a una ruta de archivos pasa', async () => {
  const app = express();
  app.use(jsonBody);
  app.post('/api/chat', (req, res) => res.json({ ok: true }));
  app.post('/api/projects/p1/static-import/files', (req, res) => res.json({ ok: true }));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const big = JSON.stringify({ data: 'a'.repeat(5 * 1024 * 1024) });
  const post = (p) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: big });
  try {
    assert.equal((await post('/api/chat')).status, 413);
    assert.equal((await post('/api/projects/p1/static-import/files')).status, 200);
  } finally { srv.close(); }
});
