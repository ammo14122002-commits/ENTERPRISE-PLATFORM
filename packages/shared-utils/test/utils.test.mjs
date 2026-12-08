import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify, isNonEmpty, nowIso } from '../dist/index.js';

test('slugify basic', () => {
  assert.equal(slugify('Hello World'), 'hello-world');
  assert.equal(slugify('  A--B  '), 'a-b');
  assert.equal(slugify(''), '');
});

test('isNonEmpty', () => {
  assert.equal(isNonEmpty('x'), true);
  assert.equal(isNonEmpty('  '), false);
  assert.equal(isNonEmpty(123), false);
});

test('nowIso is ISO', () => {
  assert.match(nowIso(), /^\d{4}-\d{2}-\d{2}T/);
});
