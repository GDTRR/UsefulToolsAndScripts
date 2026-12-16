import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { createConnection, parseOptions, runWorkflow } from '../create-connection.mjs';

const tenant = '11111111-1111-1111-1111-111111111111';
const client = '22222222-2222-2222-2222-222222222222';
const vault = '33333333-3333-3333-3333-333333333333';
const id = '44444444-4444-4444-4444-444444444444';
const args = ['--name', 'Shared refresh', '--tenant-id', tenant, '--client-id', client];
const connector = {
  type: 'FabricSqlEndpointMetadata',
  creationMethods: [{ name: 'FabricSqlEndpointMetadata.Actions', parameters: [] }],
  supportedCredentialTypes: ['OAuth2', 'ServicePrincipal'],
  supportedConnectionEncryptionTypes: ['NotEncrypted'],
};
const output = (status_code, text) => JSON.stringify({
  status: 'Success', result: { data: [{ status_code, text }] },
});
const auth = JSON.stringify({
  status: 'Success',
  result: { data: [{ logged_in: true, account: 'operator@example.test', principal_id: id, tenant_id: tenant }] },
});

test('creates a shareable connection with a Key Vault reference and removes its private request file', async () => {
  const options = parseOptions([...args, '--key-vault-connection-id', vault, '--secret-name', 'fabric-secret'], {});
  let requestFile;
  let body;
  const run = async (call) => {
    if (call[1].includes('supportedConnectionTypes')) return output(200, { value: [connector] });
    requestFile = call[call.indexOf('-i') + 1];
    assert.equal((await stat(requestFile)).mode & 0o777, 0o600);
    body = JSON.parse(await readFile(requestFile, 'utf8'));
    return output(201, { id, displayName: 'Shared refresh' });
  };
  assert.equal((await createConnection(options, { run })).id, id);
  assert.equal(body.connectivityType, 'ShareableCloud');
  assert.equal(body.connectionDetails.creationMethod, 'FabricSqlEndpointMetadata.Actions');
  assert.deepEqual(body.credentialDetails.credentials.servicePrincipalSecretReference,
    { connectionId: vault, secretName: 'fabric-secret' });
  await assert.rejects(stat(requestFile), { code: 'ENOENT' });
});

test('uses a supplied secret without placing it in CLI arguments and cleans up on failure', async () => {
  const options = parseOptions(args, { FABRIC_SP_SECRET: 'private-value' });
  let requestFile;
  const run = async (call) => {
    assert.ok(!call.some((value) => value.includes('private-value')));
    if (call[1].includes('supportedConnectionTypes')) return output(200, { value: [connector] });
    requestFile = call[call.indexOf('-i') + 1];
    const body = JSON.parse(await readFile(requestFile, 'utf8'));
    assert.equal(body.credentialDetails.credentials.servicePrincipalSecret, 'private-value');
    return output(403, { message: 'Not authorized' });
  };
  await assert.rejects(createConnection(options, { run }), /Fabric HTTP 403/);
  await assert.rejects(stat(requestFile), { code: 'ENOENT' });
});

test('rejects unsupported connectors before creating anything', async () => {
  const options = parseOptions(args, { FABRIC_SP_SECRET: 'private-value' });
  let count = 0;
  await assert.rejects(createConnection(options, { run: async () => {
    count++;
    return output(200, { value: [{ ...connector, supportedCredentialTypes: ['OAuth2'] }] });
  } }), /unsupported/);
  assert.equal(count, 1);
});

test('discovers the connector on a later page', async () => {
  const options = parseOptions(args, { FABRIC_SP_SECRET: 'private-value' });
  let pages = 0;
  const run = async (call) => {
    if (call[1].includes('supportedConnectionTypes')) {
      pages++;
      if (pages === 1) return output(200, {
        value: [], continuationToken: 'next%3D',
        continuationUri: 'https://api.fabric.microsoft.com/v1/connections/supportedConnectionTypes?continuationToken=next%3D',
      });
      assert.ok(call.includes('showAllCreationMethods=true,continuationToken=next='));
      return output(200, { value: [connector] });
    }
    return output(201, { id });
  };
  assert.equal((await createConnection(options, { run })).id, id);
  assert.equal(pages, 2);
});

test('rejects missing, conflicting, or malformed credentials', () => {
  assert.throws(() => parseOptions(args, {}), /Key Vault/);
  assert.throws(() => parseOptions([...args, '--key-vault-connection-id', vault], {}), /both/);
  assert.throws(() => parseOptions([...args, '--key-vault-connection-id', vault, '--secret-name', 'secret'],
    { FABRIC_SP_SECRET: 'private-value' }), /Unset/);
  assert.throws(() => parseOptions(['--name', 'x', '--tenant-id', 'bad', '--client-id', client],
    { FABRIC_SP_SECRET: 'private-value' }), /tenant-id/);
});

test('shows operator and redacted request, and cancellation never calls the connection API', async () => {
  const answers = ['Shared refresh', tenant, client, '1', 'private-value', 'no'];
  const shown = [];
  const calls = [];
  const questions = [];
  const result = await runWorkflow({
    env: {},
    run: async (call) => { calls.push(call); return auth; },
    ask: async (prompt, settings) => {
      questions.push({ prompt, settings });
      return answers.shift();
    },
    show: (text) => shown.push(text),
  });
  assert.equal(result, null);
  assert.deepEqual(calls.map((call) => call[0]), ['auth']);
  assert.match(shown[0], /operator@example\.test/);
  assert.match(shown.join('\n'), /POST https:\/\/api\.fabric\.microsoft\.com\/v1\/connections/);
  assert.match(shown.join('\n'), /\[REDACTED\]/);
  assert.doesNotMatch(shown.join('\n'), /private-value/);
  assert.equal(questions.find((question) => question.prompt.startsWith('Service principal client secret')).settings.secret, true);
});

test('creates only after explicit confirmation and previews the submitted Key Vault request', async () => {
  const answers = ['Shared refresh', tenant, client, '2', vault, 'fabric-secret', 'YES'];
  const shown = [];
  const calls = [];
  let submitted;
  const result = await runWorkflow({
    env: {},
    run: async (call) => {
      calls.push(call);
      if (call[0] === 'auth') return auth;
      if (call[1].includes('supportedConnectionTypes')) return output(200, { value: [connector] });
      submitted = JSON.parse(await readFile(call[call.indexOf('-i') + 1], 'utf8'));
      return output(201, { id, displayName: 'Shared refresh' });
    },
    ask: async () => answers.shift(),
    show: (text) => shown.push(text),
  });
  assert.equal(result.id, id);
  assert.deepEqual(JSON.parse(shown.find((text) => text.startsWith('{'))), submitted);
  assert.equal(calls.filter((call) => call.includes('post')).length, 1);
});

test('redacts a prompted secret from Fabric errors', async () => {
  const answers = ['Shared refresh', tenant, client, '1', 'private-value', 'YES'];
  await assert.rejects(runWorkflow({
    env: {},
    run: async (call) => {
      if (call[0] === 'auth') return auth;
      return output(403, { message: 'Rejected private-value' });
    },
    ask: async () => answers.shift(),
    show: () => {},
  }), (error) => {
    assert.match(error.message, /Rejected \[REDACTED\]/);
    assert.doesNotMatch(error.message, /private-value/);
    return true;
  });
});
