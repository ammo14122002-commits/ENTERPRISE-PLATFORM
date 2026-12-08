import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

let serverProc;
const PORT = 3199;
// Low limit to force rate limiting within the test window.
const RATE_LIMIT_MAX = 3;
const RATE_LIMIT_WINDOW_MS = 2000; // 2 seconds

// Public versioned route: triggers gateway rate limiting, no auth required.
const VERSIONED_PUBLIC_PATH = '/api/v1/auth/health';

test.before(async () => {
  serverProc = spawn('node', ['dist/index.js'], {
    env: {
      ...process.env,
      PORT: String(PORT),
      CORS_ORIGINS: 'http://localhost:3000',
      RATE_LIMIT_MAX: String(RATE_LIMIT_MAX),
      RATE_LIMIT_WINDOW_MS: String(RATE_LIMIT_WINDOW_MS),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
});

test.after(async () => {
  serverProc.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 500));
});

async function fetchVersioned() {
  return fetch(`http://localhost:${PORT}${VERSIONED_PUBLIC_PATH}`);
}

test('rate limit headers present on versioned route', async () => {
  const res = await fetchVersioned();
  // Headers are attached by the gateway for every versioned request regardless of allow/deny.
  assert.equal(res.headers.get('ratelimit-limit'), String(RATE_LIMIT_MAX));
  assert.ok(res.headers.get('ratelimit-remaining') !== null);
  assert.ok(res.headers.get('ratelimit-reset') !== null);
});

test('requests up to the limit are not rate limited; the next is 429', async () => {
  let allowed = 0;
  let limited = false;
  // Keep requesting until we either hit the 429 or exhaust a generous bound.
  // The window carries over from the previous test, so we just need to cross the limit.
  for (let i = 0; i < 10; i += 1) {
    const res = await fetchVersioned();
    if (res.status === 429) { limited = true; break; }
    allowed += 1;
  }
  assert.ok(limited, 'expected a 429 once the request count exceeds the limit');
  assert.ok(allowed >= 1, 'at least one request should pass before rate limiting kicks in');

  // Confirm the 429 shape on the next request too.
  const res = await fetchVersioned();
  assert.equal(res.status, 429);
  const body = await res.json();
  assert.equal(body.error.code, 'RATE_LIMITED');
  assert.ok(res.headers.get('retry-after'));
  assert.equal(res.headers.get('ratelimit-remaining'), '0');
});

test('rate limit window resets and requests are allowed again', async () => {
  await new Promise((resolve) => setTimeout(resolve, RATE_LIMIT_WINDOW_MS + 300));
  const res = await fetchVersioned();
  assert.notEqual(res.status, 429, 'request after window reset should not be rate limited');
  const remaining = Number(res.headers.get('ratelimit-remaining'));
  assert.ok(remaining > 0, 'remaining should be > 0 after window reset');
});
