#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const guid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const type = 'FabricSqlEndpointMetadata';
const method = 'FabricSqlEndpointMetadata.Actions';

export function parseOptions(args, env = process.env) {
  const allowed = new Set(['name', 'tenant-id', 'client-id', 'key-vault-connection-id', 'secret-name']);
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]?.startsWith('--') ? args[i].slice(2) : '';
    const value = args[i + 1];
    if (!allowed.has(key) || !value || value.startsWith('--') || Object.hasOwn(options, key)) {
      throw new Error('Invalid or repeated option. See the README for usage.');
    }
    options[key] = value;
  }
  if (!options.name || options.name.length > 200) throw new Error('--name must contain 1 to 200 characters.');
  for (const key of ['tenant-id', 'client-id']) {
    if (!guid.test(options[key] || '')) throw new Error(`--${key} must be a GUID.`);
  }
  const vaultId = options['key-vault-connection-id'];
  const secretName = options['secret-name'];
  const secret = env.FABRIC_SP_SECRET;
  if (vaultId || secretName) {
    if (!guid.test(vaultId || '') || !secretName) {
      throw new Error('Provide both a valid --key-vault-connection-id and --secret-name.');
    }
    if (secret) throw new Error('Unset FABRIC_SP_SECRET when using a Key Vault reference.');
  } else if (!secret) {
    throw new Error('Provide a Key Vault reference or set FABRIC_SP_SECRET.');
  }
  return { ...options, secret };
}

async function runFab(args) {
  const env = { ...process.env };
  delete env.FABRIC_SP_SECRET;
  try {
    const { stdout } = await execFileAsync('fab', args, {
      env, timeout: 270_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
    });
    return stdout;
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Fabric CLI not found; install it and run fab auth login.');
    throw new Error(`Fabric CLI failed: ${(error.stderr || error.stdout || error.message).trim()}`);
  }
}

async function request(run, endpoint, args = []) {
  const output = await run(['api', endpoint, ...args, '--show_headers', '--output_format', 'json']);
  let envelope;
  try {
    envelope = JSON.parse(output);
  } catch {
    throw new Error('Fabric CLI returned invalid JSON.');
  }
  if (envelope.status !== 'Success') {
    throw new Error(`Fabric CLI: ${envelope.result?.message || 'Unknown error'}`);
  }
  const response = envelope.result?.data?.[0];
  if (!response || !Number.isInteger(response.status_code)) throw new Error('Unexpected Fabric CLI response.');
  if (response.status_code < 200 || response.status_code >= 300) {
    const detail = response.text?.message || response.text?.errorCode || JSON.stringify(response.text);
    throw new Error(`Fabric HTTP ${response.status_code}: ${detail}`);
  }
  return response;
}

async function findConnector(run) {
  let token;
  const seen = new Set();
  do {
    const params = token ? `showAllCreationMethods=true,continuationToken=${token}` : 'showAllCreationMethods=true';
    const response = await request(run, 'connections/supportedConnectionTypes', ['-P', params]);
    if (response.status_code !== 200 || !Array.isArray(response.text?.value)) {
      throw new Error('Fabric returned an invalid supported connection types response.');
    }
    const match = response.text.value.find((item) => item.type === type);
    if (match) return match;
    token = response.text.continuationToken;
    if (token) {
      if (typeof token !== 'string') throw new Error('Invalid Fabric continuation token.');
      if (response.text.continuationUri) {
        const url = new URL(response.text.continuationUri);
        if (url.protocol !== 'https:' || url.hostname !== 'api.fabric.microsoft.com') {
          throw new Error('Unexpected Fabric continuation URL.');
        }
        token = url.searchParams.get('continuationToken');
      } else {
        token = decodeURIComponent(token);
      }
      if (!token || token.includes(',') || seen.has(token)) throw new Error('Invalid or repeated continuation token.');
      seen.add(token);
    }
  } while (token);
  throw new Error(`${type} is not listed among supported cloud connection types.`);
}

function buildRequest(options, redact = false) {
  const credentials = {
    credentialType: 'ServicePrincipal',
    tenantId: options['tenant-id'],
    servicePrincipalClientId: options['client-id'],
  };
  if (options.secret) {
    credentials.servicePrincipalSecret = redact ? '[REDACTED]' : options.secret;
  } else {
    credentials.servicePrincipalSecretReference = {
      connectionId: options['key-vault-connection-id'],
      secretName: options['secret-name'],
    };
  }
  return {
    connectivityType: 'ShareableCloud',
    displayName: options.name,
    connectionDetails: { type, creationMethod: method, parameters: [] },
    privacyLevel: 'Organizational',
    credentialDetails: {
      singleSignOnType: 'None',
      connectionEncryption: 'NotEncrypted',
      skipTestConnection: false,
      credentials,
    },
  };
}

export async function createConnection(options, { run = runFab } = {}) {
  const connector = await findConnector(run);
  const creation = connector.creationMethods?.find((item) => item.name === method);
  if (!creation || !Array.isArray(creation.parameters) || creation.parameters.length !== 0 ||
      !connector.supportedCredentialTypes?.includes('ServicePrincipal') ||
      !connector.supportedConnectionEncryptionTypes?.includes('NotEncrypted')) {
    throw new Error('Fabric reported an unsupported creation method, parameters, credential type, or encryption setting.');
  }
  const body = buildRequest(options);
  const dir = await mkdtemp(join(tmpdir(), 'fabric-metadata-connection-'));
  const file = join(dir, 'request.json');
  try {
    await writeFile(file, JSON.stringify(body), { mode: 0o600, flag: 'wx' });
    const response = await request(run, 'connections', ['-X', 'post', '-i', file]);
    if (response.status_code !== 201 || !guid.test(response.text?.id || '')) {
      throw new Error('Fabric did not return a valid created connection ID. Check Fabric before retrying.');
    }
    return response.text;
  } finally {
    try {
      await unlink(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await rmdir(dir);
  }
}

async function getOperator(run) {
  const output = await run(['auth', 'status', '--output_format', 'json']);
  let envelope;
  try {
    envelope = JSON.parse(output);
  } catch {
    throw new Error('Fabric CLI returned invalid authentication status JSON.');
  }
  const operator = envelope.result?.data?.[0];
  if (envelope.status !== 'Success' || operator?.logged_in !== true ||
      !operator.principal_id || !operator.tenant_id) {
    throw new Error('No active Fabric CLI identity found. Run fab auth login first.');
  }
  return operator;
}

export async function runWorkflow({ args = [], env = process.env, run = runFab, ask, show = console.log }) {
  let secret = env.FABRIC_SP_SECRET;
  try {
    const operator = await getOperator(run);
    show(`Fabric operator: ${operator.account || '(account name unavailable)'}`);
    show(`Operator principal ID: ${operator.principal_id}`);
    show(`Operator tenant ID: ${operator.tenant_id}`);
    if (operator.app_id) show(`Operator application ID: ${operator.app_id}`);
    show('The operator creates the connection; the service principal below is its stored credential.\n');

    let options;
    if (args.length) {
      options = parseOptions(args, env);
    } else {
      const name = (await ask('Connection name: ')).trim();
      const tenant = (await ask('Service principal tenant ID: ')).trim();
      const client = (await ask('Service principal application (client) ID: ')).trim();
      const source = (await ask('Credential source: 1 = client secret, 2 = Fabric Key Vault reference [1]: ')).trim();
      const input = ['--name', name, '--tenant-id', tenant, '--client-id', client];
      if (source === '' || source === '1') {
        secret = await ask('Service principal client secret (hidden): ', { secret: true });
        options = parseOptions(input, { FABRIC_SP_SECRET: secret });
      } else if (source === '2') {
        const vault = (await ask('Fabric Key Vault connection ID: ')).trim();
        const secretName = (await ask('Key Vault secret name: ')).trim();
        options = parseOptions([...input, '--key-vault-connection-id', vault, '--secret-name', secretName], {});
      } else {
        throw new Error('Credential source must be 1 or 2.');
      }
    }

    show('\nProposed API request:\nPOST https://api.fabric.microsoft.com/v1/connections');
    show(JSON.stringify(buildRequest(options, true), null, 2));
    show('\nThe script also checks supported connection types before the POST.');
    const confirmation = (await ask('Create this connection? Type YES to confirm: ')).trim();
    if (confirmation !== 'YES') {
      show('Cancelled. No connection was created.');
      return null;
    }
    const connection = await createConnection(options, { run });
    show(`Created shareable connection "${connection.displayName}" (${connection.id}).`);
    show('Share it with pipeline editors, then select it in the refresh activity.');
    return connection;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(secret ? message.replaceAll(secret, '[REDACTED]') : message);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let rl;
  try {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new Error('An interactive terminal is required for prompts and confirmation.');
    }
    let muted = false;
    const output = new Writable({
      write(chunk, encoding, callback) {
        if (!muted) process.stdout.write(chunk, encoding);
        callback();
      },
    });
    output.columns = process.stdout.columns;
    rl = createInterface({ input: process.stdin, output, terminal: true });
    const abort = new AbortController();
    rl.on('SIGINT', () => abort.abort());
    const ask = async (prompt, { secret = false } = {}) => {
      if (secret) {
        process.stdout.write(prompt);
        muted = true;
      }
      try {
        return await rl.question(secret ? '' : prompt, { signal: abort.signal });
      } finally {
        if (secret) {
          muted = false;
          process.stdout.write('\n');
        }
      }
    };
    await runWorkflow({ args: process.argv.slice(2), ask });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    console.error('If a create request was sent, check Fabric for the connection before retrying.');
    process.exitCode = 1;
  } finally {
    rl?.close();
  }
}
