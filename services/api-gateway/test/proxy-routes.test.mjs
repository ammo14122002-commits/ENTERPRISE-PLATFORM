import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Test file is at <repo>/services/api-gateway/test/; script paths are repo-relative.
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
function resolveScript(script) {
  return path.resolve(REPO_ROOT, script);
}

let gatewayProc;
let authProc, coreProc, documentProc;
const GATEWAY_PORT = 3100;
const AUTH_PORT = 4801;
const CORE_PORT = 4802;
const DOCUMENT_PORT = 4804;
const JWT_SECRET = 'test-proxy-secret-do-not-use-in-prod';

function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ iss: 'auth-service', iat: now, exp: now + 300, ...payload })).toString('base64url');
  const signingInput = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

function spawnNode(script, port, extraEnv) {
  const scriptPath = resolveScript(script);
  console.log(`SPAWN: ${scriptPath} on port ${port}`);
  const proc = spawn('node', [scriptPath], {
    env: { ...process.env, PORT: String(port), JWT_SECRET, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stderr?.on('data', (d) => console.error(`[${port}] stderr: ${d.toString().trim()}`));
  proc.on('exit', (code, signal) => console.log(`[${port}] exited: code=${code}, signal=${signal}`));
  return proc;
}

async function waitForUrl(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* keep waiting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`service did not become healthy on ${url} within ${timeoutMs}ms`);
}

test.before(async () => {
  // Upstream services first so the gateway can proxy to them.
  authProc = spawnNode('services/auth-service/dist/index.js', AUTH_PORT);
  coreProc = spawnNode('services/core-service/dist/index.js', CORE_PORT);
  documentProc = spawnNode('services/document-service/dist/index.js', DOCUMENT_PORT);
  gatewayProc = spawnNode('services/api-gateway/dist/index.js', GATEWAY_PORT, {
    AUTH_SERVICE_URL: `http://localhost:${AUTH_PORT}`,
    CORE_SERVICE_URL: `http://localhost:${CORE_PORT}`,
    DOCUMENT_SERVICE_URL: `http://localhost:${DOCUMENT_PORT}`,
  });
  await waitForUrl(`http://localhost:${GATEWAY_PORT}/health`);
});

test.after(async () => {
  gatewayProc.kill('SIGTERM');
  authProc.kill('SIGTERM');
  coreProc.kill('SIGTERM');
  documentProc.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 500));
});

test('GET /api/v1/auth/health proxies to auth-service', async () => {
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/auth/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'auth-service');
});

test('GET /api/v1/core/health with valid Customer token → 200 (proxies to core-service)', async () => {
  const token = signToken({ sub: 'u1', role: 'Customer' });
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/core/health`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 200, `expected 200, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'core-service');
});

test('GET /api/v1/core/health with missing token → 401 (gateway requires auth)', async () => {
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/core/health`);
  assert.equal(res.status, 401, `expected 401, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.error.code, 'UNAUTHORIZED');
});

test('GET /api/v1/document/health with valid Customer token → 200 (proxies to document-service)', async () => {
  const token = signToken({ sub: 'u3', role: 'Customer' });
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/document/health`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 200, `expected 200, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'document-service');
});

test('GET /api/v1/document/health with missing token → 401 (gateway requires auth)', async () => {
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/document/health`);
  assert.equal(res.status, 401, `expected 401, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.error.code, 'UNAUTHORIZED');
});

test('GET /api/v1/auth/jwks with valid token → 200 (proxies to auth-service)', async () => {
  const token = signToken({ sub: 'u4', role: 'Customer' });
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/auth/jwks`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 200, `expected 200, got ${res.status}`);
  const body = await res.json();
  assert.ok(Array.isArray(body.keys));
});

test('GET /api/v1/auth/jwks with missing token → 401 (gateway requires auth)', async () => {
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/auth/jwks`);
  assert.equal(res.status, 401, `expected 401, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.error.code, 'UNAUTHORIZED');
});

test('GET /api/v1/core/projects with valid Customer token → 200', async () => {
  const token = signToken({ sub: 'u1', role: 'Customer' });
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/core/projects`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 200, `expected 200, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.status, 'authorized');
  assert.equal(body.service, 'core-service');
});

test('GET /api/v1/core/projects with missing token → 401', async () => {
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/core/projects`);
  assert.equal(res.status, 401, `expected 401, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.error.code, 'UNAUTHORIZED');
});

test('GET /api/v1/core/projects with invalid token → 401', async () => {
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/core/projects`, {
    headers: { authorization: 'Bearer invalid.token.here' },
  });
  assert.equal(res.status, 401, `expected 401, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.error.code, 'UNAUTHORIZED');
});

test('GET /api/v1/core/projects with forbidden role → 403', async () => {
  // Procurement/Authorized Buyer is NOT in the allowlist for GET /api/v1/core/projects.
  const token = signToken({ sub: 'u2', role: 'Procurement/Authorized Buyer' });
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/core/projects`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 403, `expected 403, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.error.code, 'FORBIDDEN');
});

test('GET /api/v1/document/files with valid Customer token → 200', async () => {
  const token = signToken({ sub: 'u3', role: 'Customer' });
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/document/files`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 200, `expected 200, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.status, 'authorized');
  assert.equal(body.service, 'document-service');
});

test('GET /api/v1/document/files with missing token → 401', async () => {
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/document/files`);
  assert.equal(res.status, 401, `expected 401, got ${res.status}`);
});

test('POST /api/v1/auth/login proxies to auth-service (invalid creds → 401)', async () => {
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'nonexistent', password: 'wrong' }),
  });
  assert.equal(res.status, 401, `expected 401, got ${res.status}`);
});

test('GET /api/v1/nope → 404 not found', async () => {
  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/nope`);
  assert.equal(res.status, 404, `expected 404, got ${res.status}`);
  const body = await res.json();
  assert.equal(body.error.code, 'NOT_FOUND');
});
