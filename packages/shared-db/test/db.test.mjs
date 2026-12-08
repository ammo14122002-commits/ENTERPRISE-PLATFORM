import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildConnectionString } from '../dist/index.js';

test('buildConnectionString', () => {
  const cs = buildConnectionString({ host: 'h', port: 5432, database: 'db', user: 'u', password: 'p' });
  assert.equal(cs, 'postgres://u:p@h:5432/db');
});
