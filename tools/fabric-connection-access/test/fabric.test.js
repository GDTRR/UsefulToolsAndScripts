import test from 'node:test';
import assert from 'node:assert/strict';
import { createFabricClient } from '../fabric.js';

const output = (status_code, text, headers = {}) => JSON.stringify({
  status: 'Success', result: { data: [{ status_code, text, headers }] },
});

test('reads every page and sends the decoded continuation token as a CLI parameter', async () => {
  const calls = [];
  const responses = [
    output(200, {
      value: [{ id: 'one' }],
      continuationToken: 'abc%3D',
      continuationUri: 'https://api.fabric.microsoft.com/v1/connections?continuationToken=abc%3D',
    }),
    output(200, { value: [{ id: 'two' }] }),
  ];
  const client = createFabricClient({
    run: async (args) => { calls.push(args); return responses.shift(); },
    delay: async () => {},
  });
  assert.deepEqual(await client.listConnections(), [{ id: 'one' }, { id: 'two' }]);
  assert.ok(calls[1].includes('continuationToken=abc='));
  assert.ok(calls[1].includes('--output_format'));
});

test('adds exactly the User role using the supplied IDs', async () => {
  let args;
  const client = createFabricClient({
    run: async (value) => { args = value; return output(201, {}); },
  });
  await client.addUser('connection-id', 'user-id');
  assert.equal(args[1], 'connections/connection-id/roleAssignments');
  assert.deepEqual(JSON.parse(args[args.indexOf('-i') + 1]), {
    principal: { id: 'user-id', type: 'User' }, role: 'User',
  });
});

test('checks existing User role assignments by principal ID', async () => {
  const client = createFabricClient({
    run: async () => output(200, {
      value: [
        { principal: { id: 'other-user', type: 'User' }, role: 'UserWithReshare' },
        { principal: { id: 'target-user', type: 'User' }, role: 'Owner' },
      ],
    }),
  });
  assert.deepEqual(await client.checkUserAccess('connection-id', 'TARGET-USER'),
    { hasAccess: true, role: 'Owner' });
  assert.deepEqual(await client.checkUserAccess('connection-id', 'missing-user'),
    { hasAccess: false });
});

test('handles throttling and rejects HTTP failures despite successful CLI execution', async () => {
  const delays = [];
  let calls = 0;
  const client = createFabricClient({
    run: async () => {
      calls++;
      return calls === 1 ? output(429, {}, { 'Retry-After': '2' }) :
        output(403, { message: 'Not allowed' });
    },
    delay: async (ms) => delays.push(ms),
  });
  await assert.rejects(client.listConnections(), /Fabric HTTP 403: Not allowed/);
  assert.ok(delays.includes(2000));
  assert.equal(calls, 2);
});

test('rejects repeated pagination tokens and CLI failures', async () => {
  const page = output(200, { value: [], continuationToken: 'same' });
  const client = createFabricClient({ run: async () => page, delay: async () => {} });
  await assert.rejects(client.listConnections(), /repeated continuation token/);
  const failed = createFabricClient({
    run: async () => JSON.stringify({ status: 'Failure', result: { message: 'Sign in' } }),
  });
  await assert.rejects(failed.listConnections(), /Sign in/);
});

test('rejects an empty continuation token in the supplied URL', async () => {
  const client = createFabricClient({
    run: async () => output(200, { value: [], continuationToken: 'next',
      continuationUri: 'https://api.fabric.microsoft.com/v1/connections?continuationToken=' }),
  });
  await assert.rejects(client.listConnections(), /empty continuation token/);
});
