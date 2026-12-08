import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

let serverProc;
const PORT = 4805;
const JWT_SECRET = 'test-secret-do-not-use-in-prod';

function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ iss: 'auth-service', iat: now, exp: now + 300, ...payload })).toString('base64url');
  const signingInput = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

test.before(async () => {
  serverProc = spawn('node', ['dist/index.js'], {
    env: { ...process.env, PORT: String(PORT), JWT_SECRET },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve) => setTimeout(resolve, 1200));
});

test.after(async () => {
  serverProc.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 500));
});

test('health endpoint returns ok with full contract', async () => {
  const res = await fetch(`http://localhost:${PORT}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'notification-service');
  assert.ok(body.version);
  assert.ok(body.timestamp);
});

test('missing bearer token returns 401 on protected route', async () => {
  const res = await fetch(`http://localhost:${PORT}/api/v1/notification/preferences`);
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error.code, 'UNAUTHORIZED');
});

test('invalid bearer token returns 401', async () => {
  const res = await fetch(`http://localhost:${PORT}/api/v1/notification/preferences`, {
    headers: { authorization: 'Bearer not.a.valid.token' },
  });
  assert.equal(res.status, 401);
});

test('expired token returns 401', async () => {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ iss: 'auth-service', iat: 0, exp: 1, sub: 'u1', role: 'Customer' })).toString('base64url');
  const signingInput = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(signingInput).digest('base64url');
  const expired = `${signingInput}.${sig}`;
  const res = await fetch(`http://localhost:${PORT}/api/v1/notification/preferences`, {
    headers: { authorization: `Bearer ${expired}` },
  });
  assert.equal(res.status, 401);
});

test('valid token with allowed role returns 200 authorized', async () => {
  const token = signToken({ sub: 'u1', role: 'Customer' });
  const res = await fetch(`http://localhost:${PORT}/api/v1/notification/preferences`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'authorized');
  assert.equal(body.service, 'notification-service');
  assert.equal(body.user.id, 'u1');
  assert.equal(body.user.role, 'Customer');
});

test('valid token with role not allowed returns 403', async () => {
  // Authorized Representative is NOT allowed on GET /api/v1/notification/preferences per the role matrix.
  const token = signToken({ sub: 'u1', role: 'Authorized Representative' });
  const res = await fetch(`http://localhost:${PORT}/api/v1/notification/preferences`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error.code, 'FORBIDDEN');
});

test('unknown path returns 404 after auth+RBAC pass', async () => {
  const token = signToken({ sub: 'u1', role: 'Customer' });
  const res = await fetch(`http://localhost:${PORT}/api/v1/notification/nope`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error.code, 'NOT_FOUND');
});
