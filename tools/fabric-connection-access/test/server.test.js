import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.js';

const first = '11111111-1111-1111-1111-111111111111';
const second = '22222222-2222-2222-2222-222222222222';
const cloud = '33333333-3333-3333-3333-333333333333';
const personalCloud = '44444444-4444-4444-4444-444444444444';
const personalGateway = '55555555-5555-5555-5555-555555555555';
const unknown = '66666666-6666-6666-6666-666666666666';
const user = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

test('allows loaded gateway and shareable cloud connections but rejects personal and unknown types', async (t) => {
  const calls = [];
  const server = createServer({ fabric: {
    listConnections: async () => [
      { id: first, connectivityType: 'OnPremisesGateway' },
      { id: second, connectivityType: 'VirtualNetworkGateway' },
      { id: cloud, connectivityType: 'ShareableCloud' },
      { id: personalCloud, connectivityType: 'PersonalCloud' },
      { id: personalGateway, connectivityType: 'OnPremisesGatewayPersonal' },
      { id: unknown, connectivityType: 'FutureType' },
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
  const listed = await post('/api/connections', {});
  assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json()).connections.map(({ id, assignable }) => [id, assignable]), [
    [first, true], [second, true], [cloud, true],
    [personalCloud, false], [personalGateway, false], [unknown, false],
  ]);
  for (const id of [personalCloud, personalGateway, unknown]) {
    assert.equal((await post('/api/assign', { userId: user, connectionIds: [id] })).status, 400);
  }
  assert.equal((await post('/api/assign', { userId: user, connectionIds: [first, first] })).status, 400);
  assert.equal((await post('/api/assign', { userId: user, connectionIds: [first] }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/api/assign', { userId: user, connectionIds: [first] }, { 'x-local-token': 'wrong' })).status, 403);
  const response = await post('/api/assign', { userId: user, connectionIds: [first, second, cloud] });
  assert.deepEqual((await response.json()).results, [
    { id: first, success: true }, { id: second, success: false, error: 'Forbidden' },
    { id: cloud, success: true },
  ]);
  assert.deepEqual(calls, [[first, user], [second, user], [cloud, user]]);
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

test('reports existing cloud access without calling assignment and exposes user access', async (t) => {
  let assignmentCalls = 0;
  const server = createServer({ fabric: {
    listConnections: async () => [
      { id: first, displayName: 'Gateway one', connectivityType: 'OnPremisesGateway' },
      { id: second, displayName: 'Gateway two', connectivityType: 'VirtualNetworkGateway' },
      { id: cloud, displayName: 'Cloud one', connectivityType: 'ShareableCloud' },
    ],
    checkUserAccess: async (id) => ({
      hasAccess: id === first || id === cloud,
      role: id === first || id === cloud ? 'User' : undefined,
    }),
    addUser: async () => { assignmentCalls++; },
  } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { token } = await (await fetch(`${base}/api/session`)).json();
  const post = (path, data) => fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      origin: base,
      'content-type': 'application/json',
      'x-local-token': token,
    },
    body: JSON.stringify(data),
  });
  assert.equal((await post('/api/connections', {})).status, 200);
  const assigned = await post('/api/assign', { userId: user, connectionIds: [first, second, cloud] });
  assert.deepEqual((await assigned.json()).results, [
    { id: first, success: true, alreadyHasAccess: true, role: 'User' },
    { id: second, success: true },
    { id: cloud, success: true, alreadyHasAccess: true, role: 'User' },
  ]);
  assert.equal(assignmentCalls, 1);
  assert.equal((await fetch(`${base}/api/log`)).status, 403);
  const logResponse = await fetch(`${base}/api/log`, {
    headers: { 'x-local-token': token },
  });
  const log = await logResponse.json();
  assert.equal(log.events[0].type, 'operation_started');
  assert.ok(log.events.some((event) => event.type === 'already_has_access'));
  assert.ok(log.events.some((event) => event.type === 'added'));
  assert.equal(log.events.at(-1).type, 'completed');
  const access = await post('/api/access', { userId: user });
  assert.deepEqual((await access.json()).connections, [{
    id: first,
    displayName: 'Gateway one',
    connectivityType: 'OnPremisesGateway',
    role: 'User',
  }, {
    id: cloud,
    displayName: 'Cloud one',
    connectivityType: 'ShareableCloud',
    role: 'User',
  }]);
});
