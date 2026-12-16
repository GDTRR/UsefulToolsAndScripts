import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.js';

const first = '11111111-1111-1111-1111-111111111111';
const second = '22222222-2222-2222-2222-222222222222';
const cloud = '33333333-3333-3333-3333-333333333333';
const user = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

test('only allows loaded gateway selections and reports individual assignment failures', async (t) => {
  const calls = [];
  const server = createServer({ fabric: {
    listConnections: async () => [
      { id: first, connectivityType: 'OnPremisesGateway' },
      { id: second, connectivityType: 'VirtualNetworkGateway' },
      { id: cloud, connectivityType: 'ShareableCloud' },
    ],
    addUser: async (id, userId) => {
      calls.push([id, userId]);
      if (id === second) throw new Error('Forbidden');
    },
  } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const session = await (await fetch(`${base}/api/session`)).json();
  const post = (path, body, headers = {}) => fetch(`${base}${path}`, {
    method: 'POST',
    headers: { origin: base, 'content-type': 'application/json', 'x-local-token': session.token, ...headers },
    body: JSON.stringify(body),
  });
  assert.equal((await post('/api/assign', { userId: user, connectionIds: [first] })).status, 400);
  assert.equal((await post('/api/connections', {})).status, 200);
  assert.equal((await post('/api/assign', { userId: user, connectionIds: [cloud] })).status, 400);
  assert.equal((await post('/api/assign', { userId: user, connectionIds: [first, first] })).status, 400);
  assert.equal((await post('/api/assign', { userId: user, connectionIds: [first] }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/api/assign', { userId: user, connectionIds: [first] }, { 'x-local-token': 'wrong' })).status, 403);
  const response = await post('/api/assign', { userId: user, connectionIds: [first, second] });
  assert.deepEqual((await response.json()).results, [
    { id: first, success: true }, { id: second, success: false, error: 'Forbidden' },
  ]);
  assert.deepEqual(calls, [[first, user], [second, user]]);
});

test('a failed refresh clears the prior selectable list', async (t) => {
  let refreshes = 0;
  const server = createServer({ fabric: {
    listConnections: async () => {
      if (refreshes++) throw new Error('Not signed in');
      return [{ id: first, connectivityType: 'OnPremisesGateway' }];
    },
    addUser: async () => { throw new Error('should not be called'); },
  } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { token } = await (await fetch(`${base}/api/session`)).json();
  const post = (path, data) => fetch(`${base}${path}`, { method: 'POST',
    headers: { origin: base, 'content-type': 'application/json', 'x-local-token': token },
    body: JSON.stringify(data) });
  assert.equal((await post('/api/connections', {})).status, 200);
  assert.equal((await post('/api/connections', {})).status, 500);
  assert.equal((await post('/api/assign', { userId: user, connectionIds: [first] })).status, 400);
});
