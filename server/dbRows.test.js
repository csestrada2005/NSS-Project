import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowsSql, shapeRows, ROWS_LIMIT } from './dbRows.js';

test('rowsSql: tabla normal → select citado con tope; cualquier otra cosa → null', () => {
  assert.equal(rowsSql('clases'), `select * from public."clases" limit ${ROWS_LIMIT + 1}`);
  for (const bad of ['', 'a b', 'x"; drop table y; --', 'public.clases', 'a-b', '1abc', undefined, null, 5, 'a'.repeat(64)]) {
    assert.equal(rowsSql(bad), null, String(bad));
  }
});

test('shapeRows: vacía/nada → sin filas; más del tope → recorta y avisa', () => {
  assert.deepEqual(shapeRows(null), { rows: [], truncated: false });
  assert.deepEqual(shapeRows([]), { rows: [], truncated: false });
  const many = Array.from({ length: ROWS_LIMIT + 1 }, (_, i) => ({ i }));
  const out = shapeRows(many);
  assert.equal(out.rows.length, ROWS_LIMIT);
  assert.equal(out.truncated, true);
  assert.equal(shapeRows(many.slice(0, ROWS_LIMIT)).truncated, false);
});
