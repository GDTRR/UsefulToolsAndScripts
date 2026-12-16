import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';

const execFileAsync = promisify(execFile);
const gatewayTypes = new Set([
  'OnPremisesGateway',
  'VirtualNetworkGateway',
  'StreamingVirtualNetworkGateway',
]);

export const isGateway = (connection) => gatewayTypes.has(connection.connectivityType);
export const isAssignable = (connection) => isGateway(connection) ||
  connection.connectivityType === 'ShareableCloud';
export const isGuid = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

export async function runFab(args) {
  try {
    const { stdout } = await execFileAsync('fab', args, {
      timeout: 270_000,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error('Fabric CLI (fab) was not found. Install it and run fab auth login in a terminal.');
    }
    const detail = (error.stderr || error.stdout || error.message).trim();
    throw new Error(`Fabric CLI failed: ${detail}`);
  }
}

export function createFabricClient({ run = runFab, delay = sleep } = {}) {
  let nextCall = 0;

  async function request(endpoint, { method = 'get', body, token } = {}) {
    const args = ['api', endpoint, '-X', method, '--show_headers', '--output_format', 'json'];
    if (body) args.push('-i', JSON.stringify(body));
    if (token) {
      if (token.includes(',')) throw new Error('Fabric returned a continuation token that the CLI cannot safely pass.');
      args.push('-P', `continuationToken=${token}`);
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = nextCall - Date.now();
      if (wait > 0) await delay(wait);
      nextCall = Date.now() + 1300;
      const output = await run(args);
      let envelope;
      try {
        envelope = JSON.parse(output);
      } catch {
        throw new Error('Fabric CLI returned invalid JSON. Update the CLI and check its configuration.');
      }
      if (envelope.status !== 'Success') {
        throw new Error(`Fabric CLI: ${envelope.result?.message || 'Unknown error'}`);
      }
      const response = envelope.result?.data?.[0];
      if (!response || !Number.isInteger(response.status_code)) {
        throw new Error('Fabric CLI returned an unexpected API response.');
      }
      if (response.status_code === 429 && attempt < 3) {
        const headers = response.headers || {};
        const retryAfter = Object.entries(headers).find(([key]) => key.toLowerCase() === 'retry-after')?.[1];
        const seconds = Number(retryAfter);
        if (!retryAfter || !Number.isFinite(seconds) || seconds < 0) {
          throw new Error('Fabric rate limit exceeded; no valid Retry-After header was returned. Try again later.');
        }
        await delay(seconds * 1000);
        continue;
      }
      if (response.status_code !== (method === 'post' ? 201 : 200)) {
        const detail = response.text?.message || response.text?.errorCode || JSON.stringify(response.text);
        throw new Error(`Fabric HTTP ${response.status_code}: ${detail}`);
      }
      return response.text;
    }
  }

  async function listConnections() {
    const connections = [];
    const seen = new Set();
    let token;
    do {
      const page = await request('connections', { token });
      if (!page || !Array.isArray(page.value)) throw new Error('Fabric returned an invalid connections page.');
      connections.push(...page.value);
      if (page.continuationToken != null && typeof page.continuationToken !== 'string') {
        throw new Error('Fabric returned an invalid continuation token.');
      }
      token = page.continuationToken || undefined;
      if (token && page.continuationUri) {
        let url;
        try {
          url = new URL(page.continuationUri);
        } catch {
          throw new Error('Fabric returned an invalid continuation URL.');
        }
        if (url.protocol !== 'https:' || url.hostname !== 'api.fabric.microsoft.com' ||
            url.pathname !== '/v1/connections' || !url.searchParams.has('continuationToken')) {
          throw new Error('Fabric returned an unexpected continuation URL.');
        }
        token = url.searchParams.get('continuationToken');
        if (!token) throw new Error('Fabric returned an empty continuation token.');
      } else if (token) {
        try {
          token = decodeURIComponent(token);
        } catch {
          throw new Error('Fabric returned an invalid continuation token.');
        }
      }
      if (token && seen.has(token)) throw new Error('Fabric returned a repeated continuation token.');
      if (token) seen.add(token);
    } while (token);
    return connections;
  }

  async function addUser(connectionId, userId) {
    return request(`connections/${connectionId}/roleAssignments`, {
      method: 'post',
      body: { principal: { id: userId, type: 'User' }, role: 'User' },
    });
  }

  async function listRoleAssignments(connectionId) {
    const assignments = [];
    const seen = new Set();
    let token;
    do {
      const page = await request(`connections/${connectionId}/roleAssignments`, { token });
      if (!page || !Array.isArray(page.value)) {
        throw new Error(`Fabric returned invalid role assignments for connection ${connectionId}.`);
      }
      assignments.push(...page.value);
      if (page.continuationToken != null && typeof page.continuationToken !== 'string') {
        throw new Error(`Fabric returned an invalid role-assignment continuation token for connection ${connectionId}.`);
      }
      token = page.continuationToken || undefined;
      if (token && page.continuationUri) {
        let url;
        try {
          url = new URL(page.continuationUri);
        } catch {
          throw new Error('Fabric returned an invalid role-assignment continuation URL.');
        }
        if (url.protocol !== 'https:' || url.hostname !== 'api.fabric.microsoft.com' ||
            url.pathname !== `/v1/connections/${connectionId}/roleAssignments` ||
            !url.searchParams.has('continuationToken')) {
          throw new Error('Fabric returned an unexpected role-assignment continuation URL.');
        }
        token = url.searchParams.get('continuationToken');
        if (!token) throw new Error('Fabric returned an empty role-assignment continuation token.');
      } else if (token) {
        try {
          token = decodeURIComponent(token);
        } catch {
          throw new Error('Fabric returned an invalid role-assignment continuation token.');
        }
      }
      if (token && seen.has(token)) {
        throw new Error(`Fabric returned a repeated role-assignment continuation token for connection ${connectionId}.`);
      }
      if (token) seen.add(token);
    } while (token);
    return assignments;
  }

  async function checkUserAccess(connectionId, userId) {
    const assignments = await listRoleAssignments(connectionId);
    const match = assignments.find((assignment) =>
      assignment?.principal?.type === 'User' &&
      typeof assignment?.principal?.id === 'string' &&
      assignment.principal.id.toLowerCase() === userId.toLowerCase());
    return match ? { hasAccess: true, role: match.role } : { hasAccess: false };
  }

  return { listConnections, listRoleAssignments, checkUserAccess, addUser };
}
