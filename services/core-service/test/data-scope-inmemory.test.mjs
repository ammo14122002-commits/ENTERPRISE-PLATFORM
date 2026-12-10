// This test file uses dynamic import to ensure USE_IN_MEMORY_AUTH is set before module evaluation
process.env.USE_IN_MEMORY_AUTH = '1';

import { test } from 'node:test';
import assert from 'node:assert/strict';

// Use dynamic import so the env var is set before the service module loads
let serviceModule;

test.before(async () => {
  serviceModule = await import('../dist/services/core-service/src/index.js');
});

test('data-scope: empty membershipRegistry blocks project-scoped routes for non-owner roles', async () => {
  serviceModule.clearMemberships();

  assert.equal(await serviceModule.inProjectScope('Customer', 'user_cust_1', undefined, 'proj_123'), false);
  assert.equal(await serviceModule.inRoomScope('Customer', 'user_cust_1', undefined, 'room_456'), false);

  assert.equal(await serviceModule.inProjectScope('Worker/Technician', 'user_worker_1', undefined, 'proj_123'), false);
  assert.equal(await serviceModule.inRoomScope('Worker/Technician', 'user_worker_1', undefined, 'room_456'), false);

  assert.equal(await serviceModule.inProjectScope('Engineer/Project Manager', 'user_eng_1', undefined, 'proj_123'), false);
  assert.equal(await serviceModule.inRoomScope('Engineer/Project Manager', 'user_eng_1', undefined, 'room_456'), false);
});

test('data-scope: Owner/Super Admin bypasses data-scope (company-wide)', async () => {
  serviceModule.clearMemberships();

  assert.equal(await serviceModule.inProjectScope('Owner/Super Admin', 'user_owner_1', undefined, 'proj_123'), true);
  assert.equal(await serviceModule.inRoomScope('Owner/Super Admin', 'user_owner_1', undefined, 'room_456'), true);
  assert.equal(await serviceModule.inProjectScope('Owner/Super Admin', 'user_owner_1', undefined, 'any_project'), true);
  assert.equal(await serviceModule.inRoomScope('Owner/Super Admin', 'user_owner_1', undefined, 'any_room'), true);
});

test('data-scope: General Manager bypasses data-scope (company-wide)', async () => {
  serviceModule.clearMemberships();

  assert.equal(await serviceModule.inProjectScope('General Manager', 'user_gm_1', undefined, 'proj_123'), true);
  assert.equal(await serviceModule.inRoomScope('General Manager', 'user_gm_1', undefined, 'room_456'), true);
});

test('data-scope: membershipRegistry grants access to specific projects/rooms', async () => {
  serviceModule.clearMemberships();
  serviceModule.setMembership('user_cust_1', ['proj_123', 'proj_456'], ['room_789']);

  // Debug
  console.log('Provider type in test:', serviceModule.dataScope.provider.constructor.name);
  const membership = serviceModule.dataScope.provider.getMembership('user_cust_1');
  console.log('Membership:', membership);
  const scope = await serviceModule.dataScope.accessibleProjects('Customer', 'user_cust_1', undefined);
  console.log('accessibleProjects scope:', scope);

  assert.equal(await serviceModule.inProjectScope('Customer', 'user_cust_1', undefined, 'proj_123'), true);
  assert.equal(await serviceModule.inProjectScope('Customer', 'user_cust_1', undefined, 'proj_456'), true);
  assert.equal(await serviceModule.inProjectScope('Customer', 'user_cust_1', undefined, 'proj_999'), false);

  assert.equal(await serviceModule.inRoomScope('Customer', 'user_cust_1', undefined, 'room_789'), true);
  assert.equal(await serviceModule.inRoomScope('Customer', 'user_cust_1', undefined, 'room_999'), false);
});

test('data-scope: accessibleProjects returns null for Owner/Super Admin and General Manager', async () => {
  serviceModule.clearMemberships();
  serviceModule.setMembership('user_owner_1', ['only_this']);

  assert.equal(await serviceModule.accessibleProjects('Owner/Super Admin', 'user_owner_1', undefined), null);
  assert.equal(await serviceModule.accessibleProjects('General Manager', 'user_gm_1', undefined), null);
  const customerScope = await serviceModule.accessibleProjects('Customer', 'user_cust_1', undefined);
  assert.ok(customerScope instanceof Set);
  assert.ok(customerScope.size === 0);
});

test('data-scope: accessibleRooms returns null for Owner/Super Admin and General Manager', async () => {
  serviceModule.clearMemberships();
  serviceModule.setMembership('user_owner_1', [], ['only_this']);

  assert.equal(await serviceModule.accessibleRooms('Owner/Super Admin', 'user_owner_1', undefined), null);
  assert.equal(await serviceModule.accessibleRooms('General Manager', 'user_gm_1', undefined), null);
  const customerScope = await serviceModule.accessibleRooms('Customer', 'user_cust_1', undefined);
  assert.ok(customerScope instanceof Set);
  assert.ok(customerScope.size === 0);
});

test('data-scope: projectIdFromPath extracts project id from core routes', () => {
  assert.equal(serviceModule.projectIdFromPath('/api/v1/core/projects/proj_123'), 'proj_123');
  assert.equal(serviceModule.projectIdFromPath('/api/v1/core/projects/proj_123/stages'), 'proj_123');
  assert.equal(serviceModule.projectIdFromPath('/api/v1/core/projects/proj_123/stages/stage_1/approve'), 'proj_123');
  assert.equal(serviceModule.projectIdFromPath('/api/v1/core/projects/'), null);
  assert.equal(serviceModule.projectIdFromPath('/api/v1/core/health'), null);
  assert.equal(serviceModule.projectIdFromPath('/health'), null);
});