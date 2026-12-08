import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

let serverProc;
const PORT = 3099;

test.before(async () => {
  serverProc = spawn('node', ['dist/index.js'], {
    env: { ...process.env, PORT: String(PORT), CORS_ORIGINS: 'http://localhost:3000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
});

test.after(async () => {
  serverProc.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 500));
});

test('health endpoint returns ok', async () => {
  const res = await fetch(`http://localhost:${PORT}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'api-gateway');
  assert.ok(body.timestamp);
  assert.ok(body.version);
});

test('healthz alias works', async () => {
  const res = await fetch(`http://localhost:${PORT}/healthz`);
  assert.equal(res.status, 200);
});

test('ready endpoint returns 200 or 503 with checks', async () => {
  const res = await fetch(`http://localhost:${PORT}/ready`);
  assert.ok(res.status === 200 || res.status === 503);
  const body = await res.json();
  assert.ok(body.status === 'ok' || body.status === 'degraded');
  assert.ok(Array.isArray(body.checks));
  assert.ok(body.checks.length >= 2);
});

test('readyz alias works', async () => {
  const res = await fetch(`http://localhost:${PORT}/readyz`);
  assert.ok(res.status === 200 || res.status === 503);
});

test('correlation id echoed and generated', async () => {
  const res = await fetch(`http://localhost:${PORT}/health`, { headers: { 'X-Correlation-Id': 'test-corr-123' } });
  assert.equal(res.headers.get('x-correlation-id'), 'test-corr-123');
  const res2 = await fetch(`http://localhost:${PORT}/health`);
  assert.ok(res2.headers.get('x-correlation-id') && res2.headers.get('x-correlation-id').length > 0);
});

test('security headers present', async () => {
  const res = await fetch(`http://localhost:${PORT}/health`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.ok(res.headers.get('strict-transport-security'));
  assert.ok(res.headers.get('content-security-policy'));
});

test('CORS allowed origin', async () => {
  const res = await fetch(`http://localhost:${PORT}/health`, { headers: { Origin: 'http://localhost:3000' } });
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:3000');
});

test('CORS preflight', async () => {
  const res = await fetch(`http://localhost:${PORT}/health`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:3000', 'Access-Control-Request-Method': 'GET' },
  });
  assert.equal(res.status, 204);
});

test('404 returns error envelope', async () => {
  const res = await fetch(`http://localhost:${PORT}/nope`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.ok(body.error.correlationId);
});

test('graceful shutdown via HTTP endpoint', async () => {
  const proc = spawn('node', ['dist/index.js'], {
    env: { ...process.env, PORT: '3098', NODE_ENV: 'development', ENABLE_SHUTDOWN_ENDPOINT: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const res = await fetch('http://127.0.0.1:3098/shutdown', { method: 'POST' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'shutting down');
  const code = await new Promise((resolve) => proc.on('exit', resolve));
  assert.equal(code, 0);
});
