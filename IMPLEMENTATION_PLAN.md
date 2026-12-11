# Implementation Plan: Four Critical Database Transaction & Concurrency Issues

## Overview
This plan addresses four interrelated issues in `auth-service/src/index.ts` as ONE integrated engineering task:

| Issue | Description | Files to Modify |
|-------|-------------|-----------------|
| **A** | Atomic Registration Transactions - PostgreSQL transactions for complete registration | `auth-service/src/index.ts`, `shared-db/migrations/001_auth_schema.sql` |
| **B** | Atomic Refresh Token Rotation - DB-enforced atomic token consumption | `auth-service/src/index.ts`, `shared-db/migrations/001_auth_schema.sql` |
| **C** | Prevent Duplicate Concurrent Registrations - Unique constraints at DB level | `auth-service/src/index.ts`, `shared-db/migrations/001_auth_schema.sql` |
| **D** | Correct Database Write Failure Handling - No silent error swallowing | `auth-service/src/index.ts` |

---

## Phase 1: Database Schema Updates (`packages/shared-db/migrations/001_auth_schema.sql`)

### 1.1 Add Unique Constraints
```sql
-- Users table: ensure email uniqueness per tenant (or globally)
ALTER TABLE users ADD CONSTRAINT users_email_tenant_unique UNIQUE (email, tenant_id);

-- Refresh tokens: ensure token_hash uniqueness (already has primary key, but add explicit index)
CREATE UNIQUE INDEX IF NOT EXISTS refresh_tokens_token_hash_idx ON refresh_tokens(token_hash);
```

### 1.2 Add Indexes for Performance
```sql
-- For fast tenant lookups during registration
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- For refresh token rotation queries
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family_id ON refresh_tokens(family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON refresh_tokens(expires_at);
```

---

## Phase 2: Auth Service Implementation (`services/auth-service/src/index.ts`)

### 2.1 Issue A: Atomic Registration Transactions
**Target**: `handleRegister()` function (lines ~861-903)

**Current Problems**:
- Creates tenant (if new), then user, then association in separate queries
- No transaction boundary - partial state on failure
- Returns 201 even if DB persistence fails

**Solution**:
```typescript
async function handleRegister(req, res) {
  const client = await pgPool.connect();
  try {
    await client.query('BEGIN');
    
    // 1. Get or create tenant (with FOR UPDATE to prevent race)
    let tenantId = req.body.tenantId;
    if (!tenantId) {
      const tenantResult = await client.query(
        'INSERT INTO tenants (name, slug) VALUES ($1, $2) RETURNING id',
        [req.body.tenantName, slugify(req.body.tenantName)]
      );
      tenantId = tenantResult.rows[0].id;
    } else {
      // Verify tenant exists and lock row
      const tenantResult = await client.query(
        'SELECT id FROM tenants WHERE id = $1 FOR UPDATE',
        [tenantId]
      );
      if (tenantResult.rows.length === 0) {
        throw new Error('Tenant not found');
      }
    }
    
    // 2. Create user (unique constraint will prevent duplicates)
    const userResult = await client.query(
      `INSERT INTO users (email, password_hash, full_name, tenant_id, role, status)
       VALUES ($1, $2, $3, $4, $5, 'active')
       RETURNING id, email, full_name, role, tenant_id, created_at`,
      [email, passwordHash, fullName, tenantId, role]
    );
    
    // 3. Create user-tenant membership
    await client.query(
      'INSERT INTO user_tenants (user_id, tenant_id, role) VALUES ($1, $2, $3)',
      [userResult.rows[0].id, tenantId, role]
    );
    
    await client.query('COMMIT');
    
    // Only after commit: issue tokens and return 201
    const tokens = await issueTokens(userResult.rows[0]);
    res.status(201).json({ user: userResult.rows[0], ...tokens });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error; // Let error handler map to HTTP response
  } finally {
    client.release();
  }
}
```

### 2.2 Issue B: Atomic Refresh Token Rotation
**Target**: `handleRefresh()` (lines ~985-1085), `updateRefreshTokenInDb()`, `persistRefreshToken()`

**Current Problems**:
- Checks `used_at IS NULL` then UPDATEs in two separate queries
- Race condition: two concurrent requests can both pass check
- No DB-level atomicity

**Solution**: Use conditional UPDATE with RETURNING
```typescript
// In handleRefresh - ATOMIC rotation
const rotationResult = await client.query(
  `UPDATE refresh_tokens 
   SET used_at = NOW(), 
       replaced_by_token_hash = $1
   WHERE token_hash = $2 
     AND used_at IS NULL 
     AND expires_at > NOW()
   RETURNING id, user_id, family_id, expires_at`,
  [newTokenHash, oldTokenHash]
);

if (rotationResult.rows.length === 0) {
  // Token already used, expired, or doesn't exist
  // Revoke entire family for security
  await revokeFamilyInDb(client, familyId);
  throw new Error('Invalid or already used refresh token');
}

// Success - new token issued, old token atomically marked used
```

### 2.3 Issue C: Prevent Duplicate Concurrent Registrations
**Target**: `handleRegister()` + database unique constraint

**Current Problems**:
- In-memory check only (if any)
- No DB-level uniqueness enforcement
- Cross-instance race conditions

**Solution**:
1. Database unique constraint: `users_email_tenant_unique` on `(email, tenant_id)`
2. Catch PostgreSQL error code `23505` (unique_violation)
3. Map to HTTP 409 Conflict with clear message

```typescript
catch (error) {
  await client.query('ROLLBACK');
  if (error.code === '23505') { // unique_violation
    if (error.constraint === 'users_email_tenant_unique') {
      return res.status(409).json({ 
        error: 'Registration conflict',
        message: 'User with this email already exists in this tenant'
      });
    }
  }
  throw error;
}
```

### 2.4 Issue D: Correct Database Write Failure Handling
**Target**: All DB write operations in auth-service

**Current Problems**:
- Errors may be caught and not re-thrown
- Generic error messages don't distinguish failure types
- No fail-closed behavior for critical auth operations

**Solution**:
1. Remove try-catch that swallows errors without re-throwing
2. Add specific error classification for PostgreSQL errors
3. Fail-closed: if token persistence fails, don't issue tokens
4. Proper HTTP status mapping:
   - 23505 (unique_violation) → 409 Conflict
   - 23503 (foreign_key_violation) → 400 Bad Request
   - 40001 (serialization_failure) → 503 Service Unavailable (retryable)
   - Other DB errors → 500 Internal Server Error (fail closed)

---

## Phase 3: Testing & Verification

### 3.1 Unit Tests to Add/Update (`services/auth-service/test/workstream1.test.mjs`)
- Test atomic registration: concurrent registration attempts for same email
- Test atomic refresh rotation: concurrent refresh with same token
- Test unique constraint violation handling
- Test DB error classification and HTTP mapping
- Test transaction rollback on partial failure

### 3.2 Integration Tests
- Run against real PostgreSQL
- Verify 22+ existing tests still pass
- Verify new concurrent scenarios work correctly

---

## Phase 4: Documentation Updates

### 4.1 `CURRENT_STATUS.md`
- Record exact implementation changes
- Document test results with VERIFIED/NOT VERIFIED/BLOCKED
- Preserve historical context

### 4.2 `NEXT_ACTION.md`
- Mark integrated task complete only if ALL acceptance criteria met
- Clear distinction from future tasks

---

## Acceptance Criteria (All Must Be VERIFIED)

| # | Criterion | Verification Method |
|---|-----------|---------------------|
| 1 | Registration uses single PostgreSQL transaction | Code review + test with simulated failure mid-transaction |
| 2 | No HTTP 201 returned unless transaction commits | Integration test with DB failure injection |
| 3 | Refresh token rotation is atomic (conditional UPDATE) | Code review + concurrent request test |
| 4 | Two concurrent refresh requests: only one succeeds | Load test with 2+ parallel requests same token |
| 5 | Unique constraint on `(email, tenant_id)` exists | Schema inspection + duplicate registration test |
| 6 | Duplicate registration returns 409, not 500 | Integration test |
| 7 | No orphan tenants or partial users on failure | Test with DB failure at each step |
| 8 | DB write failures never silently swallowed | Code review + error injection tests |
| 9 | PostgreSQL errors mapped to correct HTTP codes | Unit tests for each error code |
| 10 | Fail-closed: token persistence failure → no tokens issued | Integration test |
| 11 | All existing tests pass (22 auth + 131 total) | `npm test` |
| 12 | Monorepo build passes (12/12 packages) | `pnpm build` |

---

## Implementation Order

1. **Database migration** - Add constraints/indexes first
2. **Registration transaction** - Wrap handleRegister in BEGIN/COMMIT/ROLLBACK
3. **Refresh token rotation** - Replace check-then-update with conditional UPDATE
4. **Error handling** - Add PostgreSQL error classification throughout
5. **Tests** - Add/update tests for new behaviors
6. **Verification** - Run full test suite, document results
7. **Documentation** - Update CURRENT_STATUS.md and NEXT_ACTION.md