import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEnv } from '../dist/index.js';

test('getEnv returns env value', () => {
  process.env.TEST_KEY_X = 'val';
  assert.equal(getEnv('TEST_KEY_X'), 'val');
  delete process.env.TEST_KEY_X;
});

test('getEnv fallback', () => {
  assert.equal(getEnv('MISSING_KEY_X', 'fb'), 'fb');
  assert.equal(getEnv('MISSING_KEY_X2'), '');
});
