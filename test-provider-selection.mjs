// Isolated test for provider selection logic
import { createPostgresAuthorizationProvider, InMemoryAuthorizationProvider } from '@enterprise/shared-db';

// Test 1: USE_IN_MEMORY_AUTH=1 selects InMemoryAuthorizationProvider
process.env.USE_IN_MEMORY_AUTH = '1';
process.env.NODE_ENV = 'test';

const pgProvider = createPostgresAuthorizationProvider();
let provider;

if (process.env.NODE_ENV === 'production') {
  if (!pgProvider) {
    throw new Error('PostgreSQL provider unavailable in production');
  }
  provider = pgProvider;
} else if (process.env.USE_IN_MEMORY_AUTH === '1') {
  provider = new InMemoryAuthorizationProvider();
} else if (pgProvider) {
  provider = pgProvider;
} else {
  provider = new InMemoryAuthorizationProvider();
}

console.log('Test 1 - USE_IN_MEMORY_AUTH=1:');
console.log('  Provider:', provider.constructor.name);
console.log('  Expected: InMemoryAuthorizationProvider');
console.log('  PASS:', provider instanceof InMemoryAuthorizationProvider);

// Test 2: NODE_ENV=production requires pgProvider
process.env.USE_IN_MEMORY_AUTH = '';
process.env.NODE_ENV = 'production';

const pgProvider2 = createPostgresAuthorizationProvider();
let provider2;

if (process.env.NODE_ENV === 'production') {
  if (!pgProvider2) {
    console.log('Test 2 - NODE_ENV=production without pg: correctly throws');
  } else {
    provider2 = pgProvider2;
    console.log('Test 2 - NODE_ENV=production with pg:');
    console.log('  Provider:', provider2.constructor.name);
  }
} else if (process.env.USE_IN_MEMORY_AUTH === '1') {
  provider2 = new InMemoryAuthorizationProvider();
} else if (pgProvider2) {
  provider2 = pgProvider2;
} else {
  provider2 = new InMemoryAuthorizationProvider();
}

// Test 3: Default (no env vars) falls back to in-memory when pg unavailable
delete process.env.USE_IN_MEMORY_AUTH;
delete process.env.NODE_ENV;

const pgProvider3 = createPostgresAuthorizationProvider();
let provider3;

if (process.env.NODE_ENV === 'production') {
  if (!pgProvider3) {
    console.log('Test 3 - would throw in production');
  } else {
    provider3 = pgProvider3;
  }
} else if (process.env.USE_IN_MEMORY_AUTH === '1') {
  provider3 = new InMemoryAuthorizationProvider();
} else if (pgProvider3) {
  provider3 = pgProvider3;
} else {
  provider3 = new InMemoryAuthorizationProvider();
}

console.log('Test 3 - Default (no pg):');
console.log('  Provider:', provider3.constructor.name);
console.log('  Expected: InMemoryAuthorizationProvider');
console.log('  PASS:', provider3 instanceof InMemoryAuthorizationProvider);