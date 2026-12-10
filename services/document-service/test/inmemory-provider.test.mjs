// Isolated test for InMemoryAuthorizationProvider
import { InMemoryAuthorizationProvider, DbAuthorizationManager, BYPASS_ROLES } from '@enterprise/shared-db';

const provider = new InMemoryAuthorizationProvider();
const manager = new DbAuthorizationManager(provider);

console.log('Test: InMemoryAuthorizationProvider with setMembership');
console.log('BYPASS_ROLES:', [...BYPASS_ROLES]);

// Test setMembership and accessibleProjects
provider.setMembership('user_cust_1', ['proj_123', 'proj_456'], ['room_789']);

const scope1 = await manager.accessibleProjects('Customer', 'user_cust_1', undefined);
console.log('Customer scope:', [...scope1]);
console.log('Expected: ["proj_123", "proj_456"]');
console.log('PASS:', scope1.has('proj_123') && scope1.has('proj_456') && scope1.size === 2);

// Test inProjectScope equivalent
const inProject1 = await manager.accessibleProjects('Customer', 'user_cust_1', undefined);
const inScope1 = inProject1 === null || inProject1.has('proj_123');
console.log('inProjectScope(Customer, user_cust_1, proj_123):', inScope1);
console.log('Expected: true');
console.log('PASS:', inScope1);

const inScope2 = inProject1 === null || inProject1.has('proj_999');
console.log('inProjectScope(Customer, user_cust_1, proj_999):', inScope2);
console.log('Expected: false');
console.log('PASS:', !inScope2);

// Test Owner/Super Admin bypass
const ownerScope = await manager.accessibleProjects('Owner/Super Admin', 'user_owner_1', undefined);
console.log('Owner/Super Admin scope:', ownerScope);
console.log('Expected: null');
console.log('PASS:', ownerScope === null);

// Test General Manager bypass
const gmScope = await manager.accessibleProjects('General Manager', 'user_gm_1', undefined);
console.log('General Manager scope:', gmScope);
console.log('Expected: null');
console.log('PASS:', gmScope === null);

// Test empty membership for non-bypass role
provider.clear();
const emptyScope = await manager.accessibleProjects('Customer', 'user_cust_2', undefined);
console.log('Empty Customer scope:', emptyScope, 'size:', emptyScope?.size);
console.log('Expected: empty Set');
console.log('PASS:', emptyScope instanceof Set && emptyScope.size === 0);

console.log('\nAll tests completed.');