import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PostgresAuthorizationProvider } from '../dist/authorization.js';

// ---------- helpers ----------
function makeProvider(fakeQuery) {
  return new PostgresAuthorizationProvider(fakeQuery);
}

function rowsOf(...rows) {
  return { rows };
}

// ---------- accessibleProjects ----------
test('PostgresAuthorizationProvider.accessibleProjects: returns project ids from query rows', async () => {
  let callCount = 0;
  const provider = makeProvider(async (sql, params) => {
    callCount++;
    if (callCount === 1) {
      // First call: lookup tenant_id from users table (no tenantId provided)
      assert.ok(sql.includes('SELECT tenant_id FROM users WHERE id = $1 AND status'));
      assert.deepEqual(params, ['u1']);
      return rowsOf({ tenant_id: 't1' });
    }
    // Second call: main projects query
    assert.ok(sql.includes('SELECT project_memberships.project_id FROM project_memberships'));
    assert.ok(sql.includes('INNER JOIN projects ON projects.id = project_memberships.project_id'));
    assert.ok(sql.includes('WHERE project_memberships.user_id = $1'));
    assert.ok(sql.includes("AND project_memberships.revoked_at IS NULL"));
    assert.ok(sql.includes("AND projects.status = 'active'"));
    assert.deepEqual(params, ['u1', 't1']);
    return rowsOf({ project_id: 'p1' }, { project_id: 'p2' });
  });

  const scope = await provider.accessibleProjects('Customer', 'u1');
  assert.ok(scope instanceof Set);
  assert.deepEqual([...scope].sort(), ['p1', 'p2']);
});

test('PostgresAuthorizationProvider.accessibleProjects: empty rows => deny-all empty set', async () => {
  const provider = makeProvider(async () => rowsOf());
  const scope = await provider.accessibleProjects('Customer', 'u1');
  assert.ok(scope instanceof Set);
  assert.equal(scope.size, 0);
});

test('PostgresAuthorizationProvider.accessibleProjects: bypass roles return null without querying', async () => {
  let called = false;
  const provider = makeProvider(async () => { called = true; return rowsOf(); });

  assert.equal(await provider.accessibleProjects('Owner/Super Admin', 'u1'), null);
  assert.equal(await provider.accessibleProjects('General Manager', 'u1'), null);
  assert.equal(called, false);
});

test('PostgresAuthorizationProvider.accessibleProjects: tenant filter adds tenant_id clause and param', async () => {
  let callCount = 0;
  const provider = makeProvider(async (sql, params) => {
    callCount++;
    // eslint-disable-next-line no-console
    console.log(`Call ${callCount}: SQL = ${sql}`);
    // eslint-disable-next-line no-console
    console.log(`Call ${callCount}: params = ${JSON.stringify(params)}`);
    if (callCount === 1) {
      // First call: verify tenant matches (SELECT tenant_id FROM users...)
      assert.ok(sql.includes('SELECT tenant_id FROM users WHERE id = $1 AND status'));
      assert.deepEqual(params, ['u1']);
      return rowsOf({ tenant_id: 't1' });
    }
    // Second call: main projects query
    assert.ok(sql.includes('SELECT project_memberships.project_id FROM project_memberships'));
    assert.ok(sql.includes('AND projects.tenant_id = $2'));
    assert.deepEqual(params, ['u1', 't1']);
    return rowsOf({ project_id: 'p1' });
  });

  const scope = await provider.accessibleProjects('Customer', 'u1', 't1');
  assert.deepEqual([...scope], ['p1']);
});

// ---------- accessibleRooms ----------
test('PostgresAuthorizationProvider.accessibleRooms: returns room ids from query rows', async () => {
  let callCount = 0;
  const provider = makeProvider(async (sql, params) => {
    callCount++;
    if (callCount === 1) {
      // First call: lookup tenant_id from users table (no tenantId provided)
      assert.ok(sql.includes('SELECT tenant_id FROM users WHERE id = $1 AND status'));
      assert.deepEqual(params, ['u1']);
      return rowsOf({ tenant_id: 't1' });
    }
    // Second call: main rooms query
    assert.ok(sql.includes('SELECT room_memberships.room_id FROM room_memberships'));
    assert.ok(sql.includes('INNER JOIN rooms ON rooms.id = room_memberships.room_id'));
    assert.ok(sql.includes('INNER JOIN projects ON projects.id = rooms.project_id'));
    assert.ok(sql.includes('WHERE room_memberships.user_id = $1'));
    assert.ok(sql.includes("AND room_memberships.revoked_at IS NULL"));
    assert.ok(sql.includes("AND rooms.status = 'active'"));
    assert.ok(sql.includes("AND projects.status = 'active'"));
    assert.deepEqual(params, ['u1', 't1']);
    return rowsOf({ room_id: 'r1' }, { room_id: 'r2' });
  });

  const scope = await provider.accessibleRooms('Customer', 'u1');
  assert.ok(scope instanceof Set);
  assert.deepEqual([...scope].sort(), ['r1', 'r2']);
});

test('PostgresAuthorizationProvider.accessibleRooms: empty rows => deny-all empty set', async () => {
  const provider = makeProvider(async () => rowsOf());
  const scope = await provider.accessibleRooms('Customer', 'u1');
  assert.equal(scope.size, 0);
});

test('PostgresAuthorizationProvider.accessibleRooms: bypass roles return null without querying', async () => {
  let called = false;
  const provider = makeProvider(async () => { called = true; return rowsOf(); });

  assert.equal(await provider.accessibleRooms('Owner/Super Admin', 'u1'), null);
  assert.equal(await provider.accessibleRooms('General Manager', 'u1'), null);
  assert.equal(called, false);
});

test('PostgresAuthorizationProvider.accessibleRooms: tenant filter adds tenant_id clause and param', async () => {
  let callCount = 0;
  const provider = makeProvider(async (sql, params) => {
    callCount++;
    // eslint-disable-next-line no-console
    console.log(`Call ${callCount}: SQL = ${sql}`);
    // eslint-disable-next-line no-console
    console.log(`Call ${callCount}: params = ${JSON.stringify(params)}`);
    if (callCount === 1) {
      // First call: verify tenant matches (SELECT tenant_id FROM users...)
      assert.ok(sql.includes('SELECT tenant_id FROM users WHERE id = $1 AND status'));
      assert.deepEqual(params, ['u1']);
      return rowsOf({ tenant_id: 't1' });
    }
    // Second call: main rooms query
    assert.ok(sql.includes('SELECT room_memberships.room_id FROM room_memberships'));
    assert.ok(sql.includes('AND projects.tenant_id = $2'));
    assert.deepEqual(params, ['u1', 't1']);
    return rowsOf({ room_id: 'r1' });
  });

  const scope = await provider.accessibleRooms('Customer', 'u1', 't1');
  assert.deepEqual([...scope], ['r1']);
});

// ---------- DbAuthorizationManager fails closed ----------
import { DbAuthorizationManager, InMemoryAuthorizationProvider } from '../dist/authorization.js';

test('DbAuthorizationManager: provider error fails closed (empty set)', async () => {
  const provider = new InMemoryAuthorizationProvider();
  // Simulate a provider that throws by wrapping.
  class ThrowingProvider {
    async accessibleProjects() { throw new Error('db down'); }
    async accessibleRooms() { throw new Error('db down'); }
  }
  const manager = new DbAuthorizationManager(new ThrowingProvider());

  assert.deepEqual(await manager.accessibleProjects('Customer', 'u1'), new Set());
  assert.deepEqual(await manager.accessibleRooms('Customer', 'u1'), new Set());
});

test('DbAuthorizationManager: provider null returns company-wide (true)', async () => {
  const manager = new DbAuthorizationManager(new InMemoryAuthorizationProvider());
  assert.equal(await manager.accessibleProjects('Owner/Super Admin', 'u1'), null);
  assert.equal(await manager.accessibleRooms('Owner/Super Admin', 'u1'), null);
});
