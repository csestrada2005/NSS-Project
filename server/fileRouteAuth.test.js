import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../server.js';

// El proxy de archivos probado DENTRO del servidor real (con requireAuth registrado): fileProxy.test.js lo prueba solo y por eso no vio
// que el 401 de requireAuth le cerraba el paso a todo <img> y pestaña nueva (check C6, 2026-11-21).
const hit = async (path) => {
  const srv = app.listen(0);
  try { return await fetch(`http://127.0.0.1:${srv.address().port}${path}`); } finally { srv.close(); }
};

test('/api/file llega al proxy sin cabecera de sesión: token corto = 400 «Enlace no válido» (no 401)', async () => {
  const r = await hit('/api/file/group-chat-files/g/x.png?token=corto');
  assert.equal(r.status, 400);
  assert.match(await r.text(), /Enlace no válido/);
});

test('el resto de /api/* sigue exigiendo sesión (control)', async () => {
  assert.equal((await hit('/api/cualquier-cosa')).status, 401);
});
