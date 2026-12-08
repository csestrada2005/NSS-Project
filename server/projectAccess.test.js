// SH1 — compartir proyecto: quién entra y a quién se puede invitar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isProjectMember, mayEditProject, pickInvitees } from './projectAccess.js';
import { requireProjectOwnership } from '../server.js';

// Admin falso: forge_projects devuelve el dueño; forge_project_collaborators devuelve `members` (ids aceptados).
const fakeDb = ({ owner, members = [] }) => ({
  from(table) {
    const f = {};
    const q = {
      select: () => q,
      eq: (k, v) => { f[k] = v; return q; },
      limit: async () => ({ data: members.includes(f.user_id) && f.status === 'accepted' ? [{ id: 'c1' }] : [], error: null }),
      single: async () => (table === 'forge_projects' ? { data: { user_id: owner }, error: null } : { data: null, error: { message: 'x' } }),
    };
    return q;
  },
});
const fakeRes = () => ({ statusCode: null, status(c) { this.statusCode = c; return this; }, json() { return this; } });

test('invitado aceptado pasa y queda marcado; ajeno recibe 403', async () => {
  const db = fakeDb({ owner: 'dueño', members: ['dev1'] });
  const req = { userId: 'dev1' };
  assert.equal(await requireProjectOwnership(req, fakeRes(), 'p1', db), true);
  assert.equal(req.memberOf, 'p1');
  const res = fakeRes();
  assert.equal(await requireProjectOwnership({ userId: 'otro' }, res, 'p1', db), false);
  assert.equal(res.statusCode, 403);
});

test('ownerOnly (borrar, compartir): el invitado no pasa, el dueño sí', async () => {
  const db = fakeDb({ owner: 'dueño', members: ['dev1'] });
  const res = fakeRes();
  assert.equal(await requireProjectOwnership({ userId: 'dev1' }, res, 'p1', db, true), false);
  assert.equal(res.statusCode, 403);
  assert.equal(await requireProjectOwnership({ userId: 'dueño' }, fakeRes(), 'p1', db, true), true);
});

test('mayEditProject: dueño o invitado ya aceptado en esta petición, de ESTE proyecto', () => {
  assert.equal(mayEditProject({ userId: 'a' }, { id: 'p1', user_id: 'a' }), true);
  assert.equal(mayEditProject({ userId: 'b', memberOf: 'p1' }, { id: 'p1', user_id: 'a' }), true);
  assert.equal(mayEditProject({ userId: 'b', memberOf: 'p2' }, { id: 'p1', user_id: 'a' }), false);
  assert.equal(mayEditProject({ userId: 'b' }, { id: 'p1', user_id: 'a' }), false);
  assert.equal(mayEditProject({ userId: 'a' }, null), false);
});

test('isProjectMember falla cerrado si la base se rompe', async () => {
  assert.equal(await isProjectMember({ from() { throw new Error('caída'); } }, 'p1', 'u'), false);
  assert.equal(await isProjectMember(null, 'p1', 'u'), false);
});

test('pickInvitees: solo admins/devs del equipo, sin el dueño, sin repetir', () => {
  const team = [{ id: 'a', role: 'admin' }, { id: 'd', role: 'dev' }, { id: 'v', role: 'vendedor' }, { id: 'o', role: 'admin' }];
  assert.deepEqual(pickInvitees(['d', 'd', 'v', 'o', 'x', 7, 'a'], team, 'o'), ['d', 'a']);
  assert.deepEqual(pickInvitees('d', team, 'o'), []);
});
