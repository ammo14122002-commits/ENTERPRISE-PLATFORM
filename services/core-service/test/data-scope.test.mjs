import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inProjectScope,
  inRoomScope,
  accessibleProjects,
  accessibleRooms,
  setMembership,
  clearMemberships,
  projectIdFromPath,
} from '../dist/index.js';

test('data-scope: empty membershipRegistry blocks project-scoped routes for non-owner roles', async () => {
  clearMemberships();

  assert.equal(await inProjectScope('Customer', 'user_cust_1', undefined, 'proj_123'), false);
  assert.equal(await inRoomScope('Customer', 'user_cust_1', undefined, 'room_456'), false);

  assert.equal(await inProjectScope('Worker/Technician', 'user_worker_1', undefined, 'proj_123'), false);
  assert.equal(await inRoomScope('Worker/Technician', 'user_worker_1', undefined, 'room_456'), false);

  assert.equal(await inProjectScope('Engineer/Project Manager', 'user_eng_1', undefined, 'proj_123'), false);
  assert.equal(await inRoomScope('Engineer/Project Manager', 'user_eng_1', undefined, 'room_456'), false);
});

test('data-scope: Owner/Super Admin bypasses data-scope (company-wide)', async () => {
  clearMemberships();

  assert.equal(await inProjectScope('Owner/Super Admin', 'user_owner_1', undefined, 'proj_123'), true);
  assert.equal(await inRoomScope('Owner/Super Admin', 'user_owner_1', undefined, 'room_456'), true);
  assert.equal(await inProjectScope('Owner/Super Admin', 'user_owner_1', undefined, 'any_project'), true);
  assert.equal(await inRoomScope('Owner/Super Admin', 'user_owner_1', undefined, 'any_room'), true);
});

test('data-scope: General Manager bypasses data-scope (company-wide)', async () => {
  clearMemberships();

  assert.equal(await inProjectScope('General Manager', 'user_gm_1', undefined, 'proj_123'), true);
  assert.equal(await inRoomScope('General Manager', 'user_gm_1', undefined, 'room_456'), true);
});

test('data-scope: membershipRegistry grants access to specific projects/rooms', async () => {
  clearMemberships();
  setMembership('user_cust_1', ['proj_123', 'proj_456'], ['room_789']);

  assert.equal(await inProjectScope('Customer', 'user_cust_1', undefined, 'proj_123'), true);
  assert.equal(await inProjectScope('Customer', 'user_cust_1', undefined, 'proj_456'), true);
  assert.equal(await inProjectScope('Customer', 'user_cust_1', undefined, 'proj_999'), false);

  assert.equal(await inRoomScope('Customer', 'user_cust_1', undefined, 'room_789'), true);
  assert.equal(await inRoomScope('Customer', 'user_cust_1', undefined, 'room_999'), false);
});

test('data-scope: accessibleProjects returns null for Owner/Super Admin and General Manager', async () => {
  clearMemberships();
  setMembership('user_owner_1', ['only_this']);

  assert.equal(await accessibleProjects('Owner/Super Admin', 'user_owner_1', undefined), null);
  assert.equal(await accessibleProjects('General Manager', 'user_gm_1', undefined), null);
  const customerScope = await accessibleProjects('Customer', 'user_cust_1', undefined);
  assert.ok(customerScope instanceof Set);
  assert.ok(customerScope.size === 0);
});

test('data-scope: accessibleRooms returns null for Owner/Super Admin and General Manager', async () => {
  clearMemberships();
  setMembership('user_owner_1', [], ['only_this']);

  assert.equal(await accessibleRooms('Owner/Super Admin', 'user_owner_1', undefined), null);
  assert.equal(await accessibleRooms('General Manager', 'user_gm_1', undefined), null);
  const customerScope = await accessibleRooms('Customer', 'user_cust_1', undefined);
  assert.ok(customerScope instanceof Set);
  assert.ok(customerScope.size === 0);
});

test('data-scope: projectIdFromPath extracts project id from core routes', () => {
  assert.equal(projectIdFromPath('/api/v1/core/projects/proj_123'), 'proj_123');
  assert.equal(projectIdFromPath('/api/v1/core/projects/proj_123/stages'), 'proj_123');
  assert.equal(projectIdFromPath('/api/v1/core/projects/proj_123/stages/stage_1/approve'), 'proj_123');
  assert.equal(projectIdFromPath('/api/v1/core/projects/'), null);
  assert.equal(projectIdFromPath('/api/v1/core/health'), null);
  assert.equal(projectIdFromPath('/health'), null);
});
