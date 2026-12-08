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
  membershipRegistry.clear();

  assert.equal(inProjectScope('Customer', 'user_cust_1', undefined, 'proj_123'), false);
  assert.equal(inRoomScope('Customer', 'user_cust_1', undefined, 'room_456'), false);

  assert.equal(inProjectScope('Worker/Technician', 'user_worker_1', undefined, 'proj_123'), false);
  assert.equal(inRoomScope('Worker/Technician', 'user_worker_1', undefined, 'room_456'), false);

  assert.equal(inProjectScope('Engineer/Project Manager', 'user_eng_1', undefined, 'proj_123'), false);
  assert.equal(inRoomScope('Engineer/Project Manager', 'user_eng_1', undefined, 'room_456'), false);
});

test('data-scope: Owner/Super Admin bypasses data-scope (company-wide)', () => {
  membershipRegistry.clear();

  assert.equal(inProjectScope('Owner/Super Admin', 'user_owner_1', undefined, 'proj_123'), true);
  assert.equal(inRoomScope('Owner/Super Admin', 'user_owner_1', undefined, 'room_456'), true);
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

test('data-scope: projectIdFromPath extracts project id from document routes', () => {
  // Document routes use file id as project placeholder until documents carry projectId
  assert.equal(projectIdFromPath('/api/v1/document/files/doc_123/url'), 'doc_123');
  assert.equal(projectIdFromPath('/api/v1/document/files/doc_123'), 'doc_123');
  assert.equal(projectIdFromPath('/api/v1/document/health'), null);
  assert.equal(projectIdFromPath('/health'), null);
});