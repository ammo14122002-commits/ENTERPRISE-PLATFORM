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
let upstreamProc;
const GATEWAY_PORT = 3097;
const UPSTREAM_PORT = 4807;
const JWT_SECRET = 'test-correlation-secret-do-not-use-in-prod';
const CORRELATION_ID = 'e2e-corr-12345';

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

async function waitForGateway(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://localhost:${GATEWAY_PORT}/health`);
      if (res.ok) return;
    } catch { /* keep waiting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`gateway did not become healthy on port ${GATEWAY_PORT} within ${timeoutMs}ms`);
}

test.before(async () => {
  // Upstream service first so the gateway can proxy to it.
  upstreamProc = spawnNode('services/notification-service/dist/index.js', UPSTREAM_PORT);
  gatewayProc = spawnNode('services/api-gateway/dist/index.js', GATEWAY_PORT, { NOTIFICATION_SERVICE_URL: `http://localhost:${UPSTREAM_PORT}` });
  await waitForGateway();
});

test.after(async () => {
  gatewayProc.kill('SIGTERM');
  upstreamProc.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 500));
});

test('correlation id propagates end-to-end through gateway to upstream and back', async () => {
  const token = signToken({ sub: 'u1', role: 'Customer' });

  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/notification/preferences`, {
    headers: {
      authorization: `Bearer ${token}`,
      'x-correlation-id': CORRELATION_ID,
    },
  });

  assert.equal(res.status, 200, `expected 200, got ${res.status}`);
  assert.equal(res.headers.get('x-correlation-id'), CORRELATION_ID,
    `expected correlation id ${CORRELATION_ID} echoed, got ${res.headers.get('x-correlation-id')}`);

  const body = await res.json();
  assert.equal(body.status, 'authorized');
  assert.equal(body.service, 'notification-service');
});

test('gateway generates correlation id when none provided and upstream echoes it', async () => {
  const token = signToken({ sub: 'u2', role: 'Customer' });

  const res = await fetch(`http://localhost:${GATEWAY_PORT}/api/v1/notification/preferences`, {
    headers: { authorization: `Bearer ${token}` },
  });

  assert.equal(res.status, 200);
  const cid = res.headers.get('x-correlation-id');
  assert.ok(cid && cid.length > 0, 'gateway should generate a correlation id when none provided');
  assert.notEqual(cid, '');
});
