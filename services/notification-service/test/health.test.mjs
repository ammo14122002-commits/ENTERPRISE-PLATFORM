import { test } from 'node:test';
import assert from 'node:assert/strict';

test('health endpoint returns ok', async () => {
  const res = await fetch('http://localhost:4005/health');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'notification-service');
  assert.ok(body.timestamp);
});
