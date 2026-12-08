import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inProjectScope,
  inRoomScope,
  accessibleProjects,
  accessibleRooms,
  membershipRegistry,
  projectIdFromPath,
} from '../dist/index.js';

test('data-scope: empty membershipRegistry blocks project-scoped routes for non-owner roles', () => {
  // Clear any pre-existing entries
  membershipRegistry.clear();

  // Customer with empty membershipRegistry → no access to any project
  assert.equal(inProjectScope('Customer', 'user_cust_1', undefined, 'proj_123'), false);
  assert.equal(inRoomScope('Customer', 'user_cust_1', undefined, 'room_456'), false);

  // Worker/Technician with empty membershipRegistry → no access
  assert.equal(inProjectScope('Worker/Technician', 'user_worker_1', undefined, 'proj_123'), false);
  assert.equal(inRoomScope('Worker/Technician', 'user_worker_1', undefined, 'room_456'), false);

  // Engineer/Project Manager with empty membershipRegistry → no access
  assert.equal(inProjectScope('Engineer/Project Manager', 'user_eng_1', undefined, 'proj_123'), false);
  assert.equal(inRoomScope('Engineer/Project Manager', 'user_eng_1', undefined, 'room_456'), false);
});

test('data-scope: Owner/Super Admin bypasses data-scope (company-wide)', () => {
  membershipRegistry.clear();

  assert.equal(inProjectScope('Owner/Super Admin', 'user_owner_1', undefined, 'proj_123'), true);
  assert.equal(inRoomScope('Owner/Super Admin', 'user_owner_1', undefined, 'room_456'), true);
  // even for projects/rooms not in registry
  assert.equal(inProjectScope('Owner/Super Admin', 'user_owner_1', undefined, 'any_project'), true);
  assert.equal(inRoomScope('Owner/Super Admin', 'user_owner_1', undefined, 'any_room'), true);
});

test('data-scope: General Manager bypasses data-scope (company-wide)', () => {
  membershipRegistry.clear();

  assert.equal(inProjectScope('General Manager', 'user_gm_1', undefined, 'proj_123'), true);
  assert.equal(inRoomScope('General Manager', 'user_gm_1', undefined, 'room_456'), true);
});

test('data-scope: membershipRegistry grants access to specific projects/rooms', () => {
  membershipRegistry.clear();
  membershipRegistry.set('user_cust_1', { projects: ['proj_123', 'proj_456'], rooms: ['room_789'] });

  assert.equal(inProjectScope('Customer', 'user_cust_1', undefined, 'proj_123'), true);
  assert.equal(inProjectScope('Customer', 'user_cust_1', undefined, 'proj_456'), true);
  assert.equal(inProjectScope('Customer', 'user_cust_1', undefined, 'proj_999'), false);

  assert.equal(inRoomScope('Customer', 'user_cust_1', undefined, 'room_789'), true);
  assert.equal(inRoomScope('Customer', 'user_cust_1', undefined, 'room_999'), false);
});

test('data-scope: accessibleProjects returns null for Owner/Super Admin and General Manager', () => {
  membershipRegistry.clear();
  membershipRegistry.set('user_owner_1', { projects: ['only_this'] });

  assert.equal(accessibleProjects('Owner/Super Admin', 'user_owner_1', undefined), null);
  assert.equal(accessibleProjects('General Manager', 'user_gm_1', undefined), null);
  // Non-owner returns a Set (may be empty)
  assert.ok(accessibleProjects('Customer', 'user_cust_1', undefined) instanceof Set);
  assert.ok(accessibleProjects('Customer', 'user_cust_1', undefined).size === 0);
});

test('data-scope: accessibleRooms returns null for Owner/Super Admin and General Manager', () => {
  membershipRegistry.clear();
  membershipRegistry.set('user_owner_1', { rooms: ['only_this'] });

  assert.equal(accessibleRooms('Owner/Super Admin', 'user_owner_1', undefined), null);
  assert.equal(accessibleRooms('General Manager', 'user_gm_1', undefined), null);
  assert.ok(accessibleRooms('Customer', 'user_cust_1', undefined) instanceof Set);
  assert.ok(accessibleRooms('Customer', 'user_cust_1', undefined).size === 0);
});

test('data-scope: projectIdFromPath extracts project id from core routes', () => {
  assert.equal(projectIdFromPath('/api/v1/core/projects/proj_123'), 'proj_123');
  assert.equal(projectIdFromPath('/api/v1/core/projects/proj_123/stages'), 'proj_123');
  assert.equal(projectIdFromPath('/api/v1/core/projects/proj_123/stages/stage_1/approve'), 'proj_123');
  assert.equal(projectIdFromPath('/api/v1/core/projects/'), null);
  assert.equal(projectIdFromPath('/api/v1/core/health'), null);
  assert.equal(projectIdFromPath('/health'), null);
});