import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createFabricClient, isAssignable, isGuid } from './fabric.js';

const publicDir = new URL('./public/', import.meta.url);
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > 1024 * 1024) throw new Error('Request is too large.');
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new Error('Invalid JSON request.');
  }
}

export function createServer({ fabric = createFabricClient() } = {}) {
  const secret = randomBytes(32).toString('hex');
  let allowed = new Map();
  let accessible = new Map();
  let operationLog = [];
  let busy = false;
  const server = http.createServer(async (req, res) => {
    const port = server.address()?.port;
    const host = `127.0.0.1:${port}`;
    const origin = `http://${host}`;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin) ||
        req.headers['sec-fetch-site'] === 'cross-site') {
      return send(403, { error: 'Forbidden origin.' });
    }
    const path = new URL(req.url, origin).pathname;
    try {
      if (req.method === 'GET' && files[path]) {
        const [name, type] = files[path];
        const content = await readFile(new URL(name, publicDir));
        res.writeHead(200, { 'Content-Type': type });
        res.end(content);
      } else if (req.method === 'GET' && path === '/api/session') {
        send(200, { token: secret });
      } else if (req.method === 'GET' && path === '/api/log') {
        const supplied = Buffer.from(req.headers['x-local-token'] || '');
        const expected = Buffer.from(secret);
        if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
          return send(403, { error: 'Invalid local request.' });
        }
        send(200, { events: operationLog });
      } else if (req.method === 'POST' && ['/api/connections', '/api/assign', '/api/access'].includes(path)) {
        const supplied = Buffer.from(req.headers['x-local-token'] || '');
        const expected = Buffer.from(secret);
        if (req.headers.origin !== origin || supplied.length !== expected.length ||
            !timingSafeEqual(supplied, expected) ||
            !req.headers['content-type']?.startsWith('application/json')) {
          return send(403, { error: 'Invalid local request.' });
        }
        if (busy) return send(409, { error: 'Another operation is in progress.' });
        busy = true;
        try {
          const input = await readJson(req);
          if (path === '/api/connections') {
            allowed = new Map();
            accessible = new Map();
            const connections = await fabric.listConnections();
            const nextAllowed = new Map();
            const nextAccessible = new Map();
            for (const connection of connections) {
              if (!isGuid(connection.id)) throw new Error('Fabric returned a connection with an invalid ID.');
              nextAccessible.set(connection.id.toLowerCase(), connection);
              if (isAssignable(connection)) nextAllowed.set(connection.id.toLowerCase(), connection);
            }
            allowed = nextAllowed;
            accessible = nextAccessible;
            send(200, { connections: connections.map(({ id, displayName, gatewayId, connectivityType, connectionDetails, myRole }) => ({
              id, displayName, gatewayId, connectivityType, connectionDetails, myRole,
              assignable: isAssignable({ connectivityType }),
            })) });
          } else if (path === '/api/assign') {
            if (!isGuid(input?.userId) || !Array.isArray(input.connectionIds) ||
                input.connectionIds.length === 0 || input.connectionIds.length > 10_000 ||
                input.connectionIds.some((id) => !isGuid(id))) {
              return send(400, { error: 'Provide a valid user object ID and at least one valid connection.' });
            }
            const ids = input.connectionIds.map((id) => id.toLowerCase());
            if (new Set(ids).size !== ids.length || ids.some((id) => !allowed.has(id))) {
              return send(400, { error: 'Selection contains duplicate or unavailable shareable connections. Refresh the list.' });
            }
            const results = [];
            operationLog = [{
              type: 'operation_started',
              message: `Starting assignment for ${ids.length} connection${ids.length === 1 ? '' : 's'}.`,
            }];
            for (const id of ids) {
              const connection = allowed.get(id);
              const name = connection?.displayName || id;
              try {
                operationLog.push({
                  type: 'checking_access',
                  id,
                  message: `Checking existing access for ${name} (${id})…`,
                });
                const access = fabric.checkUserAccess
                  ? await fabric.checkUserAccess(id, input.userId)
                  : { hasAccess: false };
                if (access.hasAccess) {
                  results.push({ id, success: true, alreadyHasAccess: true, role: access.role });
                  operationLog.push({
                    type: 'already_has_access',
                    id,
                    message: `${name} (${id}): already has ${access.role || 'User'} access.`,
                  });
                } else {
                  operationLog.push({
                    type: 'adding_user',
                    id,
                    message: `Adding User access to ${name} (${id})…`,
                  });
                  await fabric.addUser(id, input.userId);
                  results.push({ id, success: true });
                  operationLog.push({
                    type: 'added',
                    id,
                    message: `${name} (${id}): added User access.`,
                  });
                }
              } catch (error) {
                results.push({ id, success: false, error: error.message });
                operationLog.push({
                  type: 'failed',
                  id,
                  message: `${name} (${id}): ${error.message}`,
                });
              }
            }
            const successCount = results.filter((result) => result.success).length;
            const alreadyCount = results.filter((result) => result.alreadyHasAccess).length;
            operationLog.push({
              type: 'completed',
              message: `Finished: ${successCount - alreadyCount} added; ${alreadyCount} already had access; ${results.length - successCount} failed.`,
            });
            send(200, { results });
          } else {
            if (!isGuid(input?.userId)) {
              return send(400, { error: 'Provide a valid user object ID.' });
            }
            const allIds = [...accessible.values()].map((connection) => connection.id);
            const connections = await Promise.all(allIds.map(async (id) => {
              try {
                const access = fabric.checkUserAccess
                  ? await fabric.checkUserAccess(id, input.userId)
                  : { hasAccess: false };
                if (!access.hasAccess) return null;
                const connection = accessible.get(id.toLowerCase());
                return {
                  id,
                  displayName: connection.displayName,
                  gatewayId: connection.gatewayId,
                  connectivityType: connection.connectivityType,
                  connectionDetails: connection.connectionDetails,
                  role: access.role,
                };
              } catch (error) {
                return { id, error: error.message };
              }
            }));
            send(200, {
              connections: connections.filter((connection) => connection !== null),
            });
          }
        } finally {
          busy = false;
        }
      } else {
        send(404, { error: 'Not found.' });
      }
    } catch (error) {
      if (!res.headersSent) send(500, { error: error.message });
      else res.destroy(error);
    }
  });
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = createServer();
  server.listen(0, '127.0.0.1', () => {
    console.log(`Open http://127.0.0.1:${server.address().port}/`);
    console.log('Sign in first with: fab auth login');
    console.log('Press Ctrl+C to stop.');
  });
}
