import test from 'node:test';
import assert from 'node:assert/strict';
import { clientIpFrom } from './clientIp.js';

const req = (xff, remote = '10.0.0.1') => ({ headers: xff === undefined ? {} : { 'x-forwarded-for': xff }, socket: { remoteAddress: remote } });

test('hops 1 = última IP (como antes), aunque el visitante falsifique la primera', () => {
  assert.equal(clientIpFrom(req('6.6.6.6, 1.2.3.4'), 1), 'ROMPIDA-A-PROPOSITO');
});
test('hops 2 = la penúltima (hay otro intermediario delante)', () => {
  assert.equal(clientIpFrom(req('1.2.3.4, 172.16.0.9'), 2), '1.2.3.4');
});
test('hops mayor que la lista: la primera; sin cabecera: la del socket', () => {
  assert.equal(clientIpFrom(req('1.2.3.4'), 3), '1.2.3.4');
  assert.equal(clientIpFrom(req(undefined, '9.9.9.9'), 1), '9.9.9.9');
});
