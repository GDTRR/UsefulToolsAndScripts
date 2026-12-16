import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createFabricClient, isGateway, isGuid } from './fabric.js';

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
      } else if (req.method === 'POST' && ['/api/connections', '/api/assign'].includes(path)) {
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
            const connections = await fabric.listConnections();
            const nextAllowed = new Map();
            for (const connection of connections) {
              if (!isGuid(connection.id)) throw new Error('Fabric returned a connection with an invalid ID.');
              if (isGateway(connection)) nextAllowed.set(connection.id.toLowerCase(), connection);
            }
            allowed = nextAllowed;
            send(200, { connections: connections.map(({ id, displayName, gatewayId, connectivityType, connectionDetails, myRole }) => ({
              id, displayName, gatewayId, connectivityType, connectionDetails, myRole,
            })) });
          } else {
            if (!isGuid(input?.userId) || !Array.isArray(input.connectionIds) ||
                input.connectionIds.length === 0 || input.connectionIds.length > 10_000 ||
                input.connectionIds.some((id) => !isGuid(id))) {
              return send(400, { error: 'Provide a valid user object ID and at least one valid connection.' });
            }
            const ids = input.connectionIds.map((id) => id.toLowerCase());
            if (new Set(ids).size !== ids.length || ids.some((id) => !allowed.has(id))) {
              return send(400, { error: 'Selection contains duplicate or unavailable gateway connections. Refresh the list.' });
            }
            const results = [];
            for (const id of ids) {
              try {
                await fabric.addUser(id, input.userId);
                results.push({ id, success: true });
              } catch (error) {
                results.push({ id, success: false, error: error.message });
              }
            }
            send(200, { results });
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
