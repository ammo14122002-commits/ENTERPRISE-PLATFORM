import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { Pool } from 'pg';

// --- Real PostgreSQL integration test (no mocks, no fakes, no in-memory) ---
// Connects directly to the Docker test PostgreSQL database, inserts real
// Tenant A / Tenant B projects with active and revoked memberships, then spawns
// a real core-service HTTP server backed by the pg AuthorizationProvider and
// asserts allow/deny through real HTTP routes.

const PORT = 4812;
const JWT_SECRET = 'test-secret-do-not-use-in-prod';
const DB = {
  host: 'localhost',
  port: 5432,
  database: 'enterprise_test',
  user: 'enterprise',
  password: 'enterprise',
};

let pgPool;
let serverProc;

function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ iss: 'auth-service', iat: now, exp: now + 300, ...payload })).toString('base64url');
  const signingInput = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

test.before(async () => {
  pgPool = new Pool({ ...DB });
  // Apply schema + fixtures in the isolated test database.
  await pgPool.query(`
    TRUNCATE documents, project_memberships, rooms, room_memberships, projects, tenants, users RESTART IDENTITY CASCADE;
  `);

  // Two tenants for cross-tenant isolation tests.
  const { rows: tRows } = await pgPool.query(`
    INSERT INTO tenants (id, name, domain) VALUES
      ('00000000-0000-0000-0000-00000000000a', 'Tenant A', 'tenant-a.test'),
      ('00000000-0000-0000-0000-00000000000b', 'Tenant B', 'tenant-b.test')
    RETURNING id;
  `);
  const tenantA = tRows[0].id;
  const tenantB = tRows[1].id;

  // Users.
  await pgPool.query(`
    INSERT INTO users (id, tenant_id, email, role, status) VALUES
      ('cust-a-1', $1, 'cust@a.test', 'Customer', 'active'),
      ('eng-a-1',  $1, 'eng@a.test',  'Engineer/Project Manager', 'active'),
      ('owner-a-1',$1, 'owner@a.test','Owner/Super Admin', 'active'),
      ('cust-b-1', $2, 'cust@b.test', 'Customer', 'active'),
      ('gm-b-1',   $2, 'gm@b.test',  'General Manager', 'active')
  `, [tenantA, tenantB]);

  // Tenant A projects: proj-a-1 (active, Customer member), proj-a-2 (active, Customer NOT member), proj-a-revoked (Customer revoked).
  const { rows: pRows } = await pgPool.query(`
    INSERT INTO projects (id, tenant_id, name, status) VALUES
      ('00000000-1111-0000-0000-000000000001', $1, 'Tenant A Project 1', 'active'),
      ('00000000-1111-0000-0000-000000000002', $1, 'Tenant A Project 2', 'active'),
      ('00000000-1111-0000-0000-000000000003', $1, 'Tenant A Revoked Project', 'active'),
      ('00000000-1111-0000-0000-000000000004', $2, 'Tenant B Project 1', 'active'),
      ('00000000-1111-0000-0000-000000000005', $1, 'Tenant A Inactive Project', 'inactive')
    RETURNING id;
  `, [tenantA, tenantB]);
  const projA1 = pRows[0].id; // active, cust-a-1 member
  const projA2 = pRows[1].id; // active, cust-a-1 NOT member (cross-project)
  const projARevoked = pRows[2].id; // active, cust-a-1 revoked membership
  const projB1 = pRows[3].id; // Tenant B project (cross-tenant)
  const projAInactive = pRows[4].id; // inactive project

  // Active membership for cust-a-1 on proj-a-1.
  await pgPool.query(`
    INSERT INTO project_memberships (user_id, project_id, role, revoked_at) VALUES
      ('cust-a-1', $1, 'member', NULL);
  `, [projA1]);

  // cust-a-1 has NO membership on proj-a-2 (deny).
  // Revoked membership for cust-a-1 on proj-a-revoked.
  await pgPool.query(`
    INSERT INTO project_memberships (user_id, project_id, role, revoked_at) VALUES
      ('cust-a-1', $1, 'member', now());
  `, [projARevoked]);

  // eng-a-1 member on proj-a-1.
  await pgPool.query(`
    INSERT INTO project_memberships (user_id, project_id, role, revoked_at) VALUES
      ('eng-a-1', $1, 'member', NULL);
  `, [projA1]);

  // cust-b-1 member on proj-b-1 (Tenant B).
  await pgPool.query(`
    INSERT INTO project_memberships (user_id, project_id, role, revoked_at) VALUES
      ('cust-b-1', $1, 'member', NULL);
  `, [projB1]);

  // gm-b-1 is General Manager -> company-wide bypass (null scope).
  await pgPool.query(`
    INSERT INTO project_memberships (user_id, project_id, role, revoked_at) VALUES
      ('gm-b-1', $1, 'member', NULL);
  `, [projB1]);

  // Rooms under proj-a-1.
  const { rows: rRows } = await pgPool.query(`
    INSERT INTO rooms (id, project_id, tenant_id, name, status) VALUES
      ('00000000-2222-0000-0000-000000000001', $1, $1, 'Room A1-1', 'active'),
      ('00000000-2222-0000-0000-000000000002', $1, $1, 'Room A1-2', 'active')
    RETURNING id;
  `, [projA1]);
  const roomA11 = rRows[0].id;
  const roomA12 = rRows[1].id;

  await pgPool.query(`
    INSERT INTO room_memberships (user_id, room_id, role, revoked_at) VALUES
      ('cust-a-1', $1, 'member', NULL);
  `, [roomA11]);
});

test.after(async () => {
  serverProc?.kill('SIGTERM');
  await pgPool?.end();
});

function startServer() {
  serverProc = spawn('node', ['dist/index.js'], {
    env: { ...process.env, PORT: String(PORT), JWT_SECRET, NODE_ENV: '', PGHOST: DB.host, PGPORT: String(DB.port), PGDATABASE: DB.database, PGUSER: DB.user, PGPASSWORD: DB.password },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve) => setTimeout(resolve, 1200));
}

// Test through direct provider calls (bypass HTTP) for precise data-scope assertions.
import { createPostgresAuthorizationProvider, DbAuthorizationManager } from '@enterprise/shared-db';

const testDbConfig = {
  host: 'localhost',
  port: 5432,
  database: 'enterprise_test',
  user: 'enterprise',
  password: 'enterprise',
};

test('PG data-scope: active membership grants access to project', async () => {
  const provider = createPostgresAuthorizationProvider(testDbConfig);
  assert.ok(provider);
  const manager = new DbAuthorizationManager(provider);
  const scope = await manager.accessibleProjects('Customer', 'cust-a-1', undefined);
  assert.ok(scope instanceof Set);
  assert.ok(scope.has('00000000-1111-0000-0000-000000000001'), 'cust-a-1 should access proj-a-1');
  assert.ok(!scope.has('00000000-1111-0000-0000-000000000002'), 'cust-a-1 should NOT access proj-a-2 (no membership)');
});

test('PG data-scope: revoked membership denies access', async () => {
  const provider = createPostgresAuthorizationProvider(testDbConfig);
  const manager = new DbAuthorizationManager(provider);
  const scope = await manager.accessibleProjects('Customer', 'cust-a-1', undefined);
  assert.ok(!scope.has('00000000-1111-0000-0000-000000000003'), 'cust-a-1 should NOT access revoked project');
});

test('PG data-scope: cross-tenant denial (Tenant A customer cannot see Tenant B project)', async () => {
  const provider = createPostgresAuthorizationProvider(testDbConfig);
  const manager = new DbAuthorizationManager(provider);
  // cust-b-1 accesses Tenant B project (member) -> allowed.
  const scopeB = await manager.accessibleProjects('Customer', 'cust-b-1', undefined);
  assert.ok(scopeB.has('00000000-1111-0000-0000-000000000004'), 'cust-b-1 should access proj-b-1');
  // cust-a-1 should not see Tenant B project (no membership + different tenant).
  const scopeA = await manager.accessibleProjects('Customer', 'cust-a-1', undefined);
  assert.ok(!scopeA.has('00000000-1111-0000-0000-000000000004'), 'cust-a-1 should NOT access proj-b-1 (cross-tenant)');
});

test('PG data-scope: Owner/Super Admin bypasses (company-wide null)', async () => {
  const provider = createPostgresAuthorizationProvider(testDbConfig);
  const manager = new DbAuthorizationManager(provider);
  const scope = await manager.accessibleProjects('Owner/Super Admin', 'owner-a-1', undefined);
  assert.equal(scope, null, 'Owner/Super Admin gets company-wide null scope');
});

test('PG data-scope: General Manager bypasses (company-wide null)', async () => {
  const provider = createPostgresAuthorizationProvider(testDbConfig);
  const manager = new DbAuthorizationManager(provider);
  const scope = await manager.accessibleProjects('General Manager', 'gm-b-1', undefined);
  assert.equal(scope, null, 'General Manager gets company-wide null scope');
});

test('PG data-scope: tenant filter restricts to tenant', async () => {
  const provider = createPostgresAuthorizationProvider(testDbConfig);
  const manager = new DbAuthorizationManager(provider);
  // cust-a-1 with tenantId filter = Tenant A should see proj-a-1 but not proj-b-1.
  const scope = await manager.accessibleProjects('Customer', 'cust-a-1', '00000000-0000-0000-0000-00000000000a');
  assert.ok(scope.has('00000000-1111-0000-0000-000000000001'));
  assert.ok(!scope.has('00000000-1111-0000-0000-000000000004'));
});

// HTTP route enforcement tests against the real pg-backed service.
test('PG HTTP: Customer with active membership accesses own project -> 200', async () => {
  await startServer();
  const token = signToken({ sub: 'cust-a-1', role: 'Customer', tenantId: '00000000-0000-0000-0000-00000000000a' });
  const res = await fetch(`http://localhost:${PORT}/api/v1/core/projects/00000000-1111-0000-0000-000000000001`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 200);
});

test('PG HTTP: Customer without membership on project -> 403 project not in scope', async () => {
  const token = signToken({ sub: 'cust-a-1', role: 'Customer', tenantId: '00000000-0000-0000-0000-00000000000a' });
  const res = await fetch(`http://localhost:${PORT}/api/v1/core/projects/00000000-1111-0000-0000-000000000002`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error.code, 'FORBIDDEN');
});

test('PG HTTP: Revoked membership -> 403', async () => {
  const token = signToken({ sub: 'cust-a-1', role: 'Customer', tenantId: '00000000-0000-0000-0000-00000000000a' });
  const res = await fetch(`http://localhost:${PORT}/api/v1/core/projects/00000000-1111-0000-0000-000000000003`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 403);
});

test('PG HTTP: Cross-tenant project access denied -> 403', async () => {
  const token = signToken({ sub: 'cust-a-1', role: 'Customer', tenantId: '00000000-0000-0000-0000-00000000000a' });
  const res = await fetch(`http://localhost:${PORT}/api/v1/core/projects/00000000-1111-0000-0000-000000000004`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 403);
});

test('PG HTTP: Owner/Super Admin bypasses data-scope -> 200 on any project', async () => {
  const token = signToken({ sub: 'owner-a-1', role: 'Owner/Super Admin', tenantId: '00000000-0000-0000-0000-00000000000a' });
  const res = await fetch(`http://localhost:${PORT}/api/v1/core/projects/00000000-1111-0000-0000-000000000004`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(res.status, 200);
});
