// Debug script to check which provider is being used
process.env.USE_IN_MEMORY_AUTH = '1';

import { createPostgresAuthorizationProvider, InMemoryAuthorizationProvider } from '@enterprise/shared-db';

const pgProvider = createPostgresAuthorizationProvider();
console.log('pgProvider:', pgProvider ? 'created' : 'null');
console.log('pg installed:', !!pgProvider);

// Check what the service actually uses
import { dataScope, setMembership, clearMemberships } from '../dist/index.js';
console.log('dataScope loaded:', !!dataScope);
console.log('setMembership loaded:', !!setMembership);
console.log('clearMemberships loaded:', !!clearMemberships);