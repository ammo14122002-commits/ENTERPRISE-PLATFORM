import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateOpenApi } from '../../../scripts/validate-openapi.mjs';

// Import dist with a free port so importing (which starts server.listen) does not
// collide with an already-bound port 3001 (e.g. Docker/WSL relay on this machine).
process.env.PORT = '49152';
const { OPENAPI_SPECS, OPENAPI_AGGREGATE, server } = await import('../dist/index.js');

test('openapi auth spec is valid', () => {
  const errors = validateOpenApi(OPENAPI_SPECS.auth, { label: 'auth' });
  assert.equal(errors.length, 0, `auth spec errors: ${errors.join(', ')}`);
});

test('openapi core spec is valid', () => {
  const errors = validateOpenApi(OPENAPI_SPECS.core, { label: 'core' });
  assert.equal(errors.length, 0, `core spec errors: ${errors.join(', ')}`);
});

test('openapi document spec is valid', () => {
  const errors = validateOpenApi(OPENAPI_SPECS.document, { label: 'document' });
  assert.equal(errors.length, 0, `document spec errors: ${errors.join(', ')}`);
});

test('openapi notification spec is valid', () => {
  const errors = validateOpenApi(OPENAPI_SPECS.notification, { label: 'notification' });
  assert.equal(errors.length, 0, `notification spec errors: ${errors.join(', ')}`);
});

test('openapi aggregate spec is valid', () => {
  const errors = validateOpenApi(OPENAPI_AGGREGATE, { label: 'aggregate' });
  assert.equal(errors.length, 0, `aggregate spec errors: ${errors.join(', ')}`);
});

test('openapi specs expose all four services', () => {
  assert.ok(OPENAPI_SPECS.auth);
  assert.ok(OPENAPI_SPECS.core);
  assert.ok(OPENAPI_SPECS.document);
  assert.ok(OPENAPI_SPECS.notification);
  assert.equal(Object.keys(OPENAPI_SPECS).length, 4);
});

test('openapi aggregate has security scheme BearerAuth', () => {
  const schemes = OPENAPI_AGGREGATE.components.securitySchemes;
  assert.ok(schemes.BearerAuth);
  assert.equal(schemes.BearerAuth.type, 'http');
  assert.equal(schemes.BearerAuth.scheme, 'bearer');
  assert.equal(schemes.BearerAuth.bearerFormat, 'JWT');
});

test('close api-gateway test server', async (t) => {
  // server.listen() is async (started as a side effect of the import above);
  // only close if it actually reached the listening state.
  if (server.listening) {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
