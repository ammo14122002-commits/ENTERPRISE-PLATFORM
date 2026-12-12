import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

// ---------------------------------------------------------------- Configuration
const PORT = process.env.PORT ? Number(process.env.PORT) : 4001;
const SERVICE = 'auth-service';
const VERSION = '0.1.0';
const JWT_SECRET = process.env.JWT_SECRET ?? '';
const JWT_PREVIOUS_SECRET = process.env.JWT_PREVIOUS_SECRET ?? '';
const JWT_ISSUER = process.env.JWT_ISSUER ?? 'auth-service';
const JWT_TTL_SECONDS = Number(process.env.JWT_TTL_SECONDS ?? 900);          // 15 min access token
const JWT_REFRESH_TTL_SECONDS = Number(process.env.JWT_REFRESH_TTL_SECONDS ?? 604800); // 7 days refresh
const JWT_RESET_TTL_SECONDS = Number(process.env.JWT_RESET_TTL_SECONDS ?? 900);   // 15 min reset token
const JWT_VERIFY_TTL_SECONDS = Number(process.env.JWT_VERIFY_TTL_SECONDS ?? 86400); // 1 day verify token

// Database connection pool configuration
const PG_POOL_MAX = Number(process.env.PG_POOL_MAX ?? 20);
const PG_POOL_IDLE_TIMEOUT_MS = Number(process.env.PG_POOL_IDLE_TIMEOUT_MS ?? 30000);
const PG_POOL_CONNECTION_TIMEOUT_MS = Number(process.env.PG_POOL_CONNECTION_TIMEOUT_MS ?? 5000);
const PG_QUERY_TIMEOUT_MS = Number(process.env.PG_QUERY_TIMEOUT_MS ?? 10000);
const PG_MAX_RETRIES = Number(process.env.PG_MAX_RETRIES ?? 3);
const PG_RETRY_DELAY_MS = Number(process.env.PG_RETRY_DELAY_MS ?? 100);

// Default tenant for new registrations (can be overridden by admin or invitation flow)
const DEFAULT_TENANT_ID = process.env.DEFAULT_TENANT_ID ?? '';

// Brute-force / lockout configuration (fixed window, per IP and per username).
const BF_MAX_ATTEMPTS = Number(process.env.BF_MAX_ATTEMPTS ?? 5);
const BF_WINDOW_MS = Number(process.env.BF_WINDOW_MS ?? 900000);   // 15 min window
const BF_LOCKOUT_MS = Number(process.env.BF_LOCKOUT_MS ?? 1800000); // 30 min lockout

if (!JWT_SECRET) {
  // eslint-disable-next-line no-console
  console.warn('[auth-service] JWT_SECRET is not set — token issuance will fail until configured');
}

// ---------------------------------------------------------------- Password hashing (scrypt, node:crypto, no new deps)
const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;

function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES);
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  return { salt: base64Url(salt), hash: base64Url(derived) };
}

function verifyPassword(password: string, salt: string, hash: string): boolean {
  try {
    const saltBuf = Buffer.from(salt, 'base64url');
    const hashBuf = Buffer.from(hash, 'base64url');
    if (saltBuf.length !== SCRYPT_SALT_BYTES || hashBuf.length !== SCRYPT_KEYLEN) return false;
    const derived = crypto.scryptSync(password, saltBuf, SCRYPT_KEYLEN);
    if (derived.length !== hashBuf.length) return false;
    return crypto.timingSafeEqual(derived, hashBuf);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- Key rotation / JWKS (no secret material exposed)
function keyId(secret: string): string {
  return base64Url(crypto.createHash('sha256').update(secret).digest()).slice(0, 8);
}

const CURRENT_KID = keyId(JWT_SECRET);

// Signing secrets tried in order: current first, then previous (supports key rotation without
// invalidating all outstanding tokens mid-rotation). Never exposes secret material.
const SIGNING_SECRETS: string[] = [JWT_SECRET, JWT_PREVIOUS_SECRET].filter(Boolean);

function signJwt(payload: Record<string, unknown>): string {
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: CURRENT_KID }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64Url(
    JSON.stringify({
      iss: JWT_ISSUER,
      iat: now,
      exp: now + JWT_TTL_SECONDS,
      ...payload,
    })
  );
  const signingInput = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

interface JwtPayload {
  sub?: string;
  role?: string;
  roles?: string[];
  exp?: number;
  iat?: number;
  iss?: string;
  tenantId?: string;
  [key: string]: unknown;
}

interface JwtResult { valid: boolean; payload?: JwtPayload; error?: string; }

function base64UrlToBuffer(input: string): Buffer | null {
  try { return Buffer.from(input, 'base64url'); } catch { return null; }
}

function decodePayload<T>(b64url: string): T | null {
  try { return JSON.parse(Buffer.from(b64url, 'base64url').toString('utf8')) as T; } catch { return null; }
}

function verifyJwt(token: string): JwtResult {
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, error: 'malformed token' };
  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBuf = base64UrlToBuffer(sigB64);
  if (!sigBuf) return { valid: false, error: 'invalid signature encoding' };

  let verified = false;
  let usedSecret = '';
  for (const secret of SIGNING_SECRETS) {
    const expected = crypto.createHmac('sha256', secret).update(signingInput).digest();
    const expectedBuf = Buffer.from(expected);
    if (sigBuf.length !== expectedBuf.length) continue;
    if (crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      verified = true;
      usedSecret = secret;
      break;
    }
  }
  if (!verified) return { valid: false, error: 'invalid signature' };

  const payload = decodePayload<JwtPayload>(payloadB64);
  if (!payload) return { valid: false, error: 'invalid payload' };
  if (payload.exp && Date.now() >= payload.exp * 1000) return { valid: false, error: 'token expired' };
  if (payload.iss && payload.iss !== JWT_ISSUER) return { valid: false, error: 'invalid issuer' };
  return { valid: true, payload };
}

// JWKS publishes ONLY public key material (kid/kty/use/alg). The symmetric secret `k` is
// deliberately never included — publishing it would let anyone forge tokens.
function getJwks(): Record<string, unknown> {
  return {
    keys: [
      { kid: CURRENT_KID, kty: 'oct', use: 'sig', alg: 'HS256' },
    ],
    version: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------- PostgreSQL connection (for tenant lookup & token persistence)
const require = createRequire(import.meta.url);

interface DbConfig { host: string; port: number; database: string; user: string; password: string; }
function buildConnectionString(cfg: DbConfig): string {
  return `postgres://${cfg.user}:${cfg.password}@${cfg.host}:${cfg.port}/${cfg.database}`;
}
function defaultDbConfig(): DbConfig {
  return {
    host: process.env.PGHOST ?? 'localhost',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'enterprise',
    user: process.env.PGUSER ?? 'enterprise',
    password: process.env.PGPASSWORD ?? 'enterprise',
  };
}

// Refresh token persistence schema (run as migration)
// CREATE TABLE IF NOT EXISTS refresh_tokens (
//   token_hash     VARCHAR(64) PRIMARY KEY,  -- SHA256 of the refresh token
//   user_id        VARCHAR(255) NOT NULL,
//   family_id      VARCHAR(64) NOT NULL,
//   revoked        BOOLEAN NOT NULL DEFAULT FALSE,
//   used           BOOLEAN NOT NULL DEFAULT FALSE,
//   expires_at     TIMESTAMPTZ NOT NULL,
//   issued_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
//   created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
// );
// CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);
// CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family_id ON refresh_tokens(family_id);
// CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON refresh_tokens(expires_at);

// Users table schema for registration (already in migration 001_auth_schema.sql)
// CREATE TABLE IF NOT EXISTS users (
//   id              VARCHAR(255) PRIMARY KEY,
//   tenant_id       UUID NOT NULL REFERENCES tenants(id),
//   email           VARCHAR(255) UNIQUE,
//   name            VARCHAR(255),
//   role            VARCHAR(100),
//   status          VARCHAR(50) NOT NULL DEFAULT 'active',
//   created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
//   updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
// );

// Error classification for tenant lookup failures
export type TenantLookupErrorCode =
  | 'PG_UNAVAILABLE'        // PostgreSQL pool not initialized or connection failed
  | 'PG_QUERY_FAILED'       // Query execution failed (timeout, syntax, etc.)
  | 'USER_NOT_FOUND'        // No user row with given ID
  | 'USER_INACTIVE'         // User exists but status != 'active'
  | 'TENANT_MISSING'        // User row has NULL tenant_id (data integrity issue)
  | 'TENANT_INACTIVE'       // Tenant exists but status != 'active'
  | 'INVALID_TENANT_ID'     // tenant_id format invalid (not UUID)
  | 'INTERNAL_AUTH_FAILURE' // Unexpected error during lookup
  | 'NOT_READY'             // Service not ready (DB not verified)
  | 'CONFLICT';             // Unique constraint violation (duplicate username/email)

export class TenantLookupError extends Error {
  constructor(
    public readonly code: TenantLookupErrorCode,
    message: string,
    public readonly originalError?: Error
  ) {
    super(message);
    this.name = 'TenantLookupError';
  }
}

// Database error classification for write operations
export type DbWriteErrorCode =
  | 'UNIQUE_VIOLATION'        // 23505 - duplicate key
  | 'FOREIGN_KEY_VIOLATION'   // 23503 - FK constraint failed
  | 'SERIALIZATION_FAILURE'   // 40001 - deadlock/serialization conflict
  | 'CHECK_VIOLATION'         // 23514 - check constraint failed
  | 'NOT_NULL_VIOLATION'      // 23502 - null in non-null column
  | 'CONNECTION_FAILURE'      // ECONNREFUSED, ENOTFOUND, ETIMEDOUT
  | 'QUERY_FAILED'            // Other query errors
  | 'NOT_READY';              // Pool not initialized

export class DbWriteError extends Error {
  constructor(
    public readonly code: DbWriteErrorCode,
    message: string,
    public readonly pgCode?: string,
    public readonly constraint?: string,
    public readonly originalError?: Error
  ) {
    super(message);
    this.name = 'DbWriteError';
  }
}

function classifyPgError(err: unknown): DbWriteError {
  const pgError = err as Error & { code?: string; constraint?: string };

  // Connection failures
  if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
    return new DbWriteError('CONNECTION_FAILURE', 'Database connection failed', pgError.code, undefined, pgError);
  }

  // PostgreSQL error codes
  switch (pgError.code) {
    case '23505': // unique_violation
      return new DbWriteError('UNIQUE_VIOLATION', 'Unique constraint violation', pgError.code, pgError.constraint, pgError);
    case '23503': // foreign_key_violation
      return new DbWriteError('FOREIGN_KEY_VIOLATION', 'Foreign key constraint violation', pgError.code, pgError.constraint, pgError);
    case '40001': // serialization_failure
      return new DbWriteError('SERIALIZATION_FAILURE', 'Transaction serialization failure', pgError.code, undefined, pgError);
    case '23514': // check_violation
      return new DbWriteError('CHECK_VIOLATION', 'Check constraint violation', pgError.code, pgError.constraint, pgError);
    case '23502': // not_null_violation
      return new DbWriteError('NOT_NULL_VIOLATION', 'Not null constraint violation', pgError.code, pgError.constraint, pgError);
    default:
      return new DbWriteError('QUERY_FAILED', 'Database query failed', pgError.code, pgError.constraint, pgError);
  }
}

function mapDbWriteErrorToHttp(error: DbWriteError): { status: number; code: string; message: string } {
  switch (error.code) {
    case 'UNIQUE_VIOLATION':
      if (error.constraint === 'users_email_tenant_unique') {
        return { status: 409, code: 'CONFLICT', message: 'User with this email already exists in this tenant' };
      }
      return { status: 409, code: 'CONFLICT', message: 'Resource already exists' };
    case 'FOREIGN_KEY_VIOLATION':
      return { status: 400, code: 'BAD_REQUEST', message: 'Invalid reference: related resource does not exist' };
    case 'SERIALIZATION_FAILURE':
      return { status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Transaction conflict, please retry' };
    case 'CHECK_VIOLATION':
    case 'NOT_NULL_VIOLATION':
      return { status: 400, code: 'BAD_REQUEST', message: 'Invalid data provided' };
    case 'CONNECTION_FAILURE':
      return { status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database temporarily unavailable' };
    case 'NOT_READY':
      return { status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Service not ready' };
    default:
      return { status: 500, code: 'INTERNAL_ERROR', message: 'Database operation failed' };
  }
}

interface PgPool {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  end: () => Promise<void>;
  on: (event: 'error', listener: (err: Error) => void) => void;
  connect: () => Promise<{ query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; release: () => void }>;
}

let pgPool: PgPool | null = null;
let pgReady = false; // Readiness gate: true only after successful connectivity verification

// Query with retry logic for transient failures
async function queryWithRetry(sql: string, params?: unknown[], retries = PG_MAX_RETRIES): Promise<{ rows: Record<string, unknown>[] }> {
  if (!pgPool) throw new TenantLookupError('NOT_READY', 'PostgreSQL pool not initialized');

  let lastError: Error | undefined;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      // Use Promise.race with timeout
      const queryPromise = pgPool.query(sql, params);
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Query timeout')), PG_QUERY_TIMEOUT_MS)
      );
      return await Promise.race([queryPromise, timeoutPromise]);
    } catch (err) {
      lastError = err as Error;
      const pgError = err as Error & { code?: string };

      // Don't retry on non-transient errors
      const isTransient = pgError.code === 'ECONNREFUSED' ||
                          pgError.code === 'ENOTFOUND' ||
                          pgError.code === 'ETIMEDOUT' ||
                          pgError.code === '57P01' || // admin shutdown
                          pgError.code === '57P02' || // crash shutdown
                          pgError.code === '57P03' || // cannot connect now
                          pgError.message.includes('timeout');

      if (!isTransient || attempt === retries) {
        throw err;
      }

      // Exponential backoff with jitter
      const delay = PG_RETRY_DELAY_MS * Math.pow(2, attempt) + Math.random() * 100;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

async function initPgPool(): Promise<boolean> {
  let pg: { Pool: new (config: { connectionString: string; max?: number; idleTimeoutMillis?: number; connectionTimeoutMillis?: number }) => PgPool };
  try {
    pg = require('pg') as { Pool: new (config: { connectionString: string; max?: number; idleTimeoutMillis?: number; connectionTimeoutMillis?: number }) => PgPool };
  } catch {
    pgReady = false;
    return false;
  }
  const config = defaultDbConfig();
  const connectionString = buildConnectionString(config);

  // Configure pool with production-ready settings
  const pool = new pg.Pool({
    connectionString,
    max: PG_POOL_MAX,
    idleTimeoutMillis: PG_POOL_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: PG_POOL_CONNECTION_TIMEOUT_MS,
  });

  // Handle pool errors to prevent unhandled rejection
  pool.on('error', (err: Error) => {
    console.error('[auth-service] Unexpected PostgreSQL pool error:', err);
    // Don't set pgReady = false here - let individual queries fail and recover
  });

  // Verify actual connectivity with a real query before marking ready
  try {
    await pool.query('SELECT 1');
    // Verify required tables exist (users, tenants, credentials, refresh_tokens)
    const { rows: tableCheck } = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('users', 'tenants', 'credentials', 'refresh_tokens')
    `);
    if (tableCheck.length < 4) {
      console.warn('[auth-service] Some required tables missing. Expected: users, tenants, refresh_tokens');
      console.warn('[auth-service] Found:', tableCheck.map(r => r.table_name).join(', '));
      // Don't fail - allow dev mode without all tables
    }
    pgPool = pool;
    pgReady = true;
    console.log('[auth-service] PostgreSQL pool initialized with config: max=' + PG_POOL_MAX + ', idleTimeout=' + PG_POOL_IDLE_TIMEOUT_MS + 'ms');
    return true;
  } catch (err) {
    // Clean up pool on verification failure
    await pool.end().catch(() => {});
    pgPool = null;
    pgReady = false;
    console.error('[auth-service] PostgreSQL connectivity verification failed:', err);
    return false;
  }
}

async function closePgPool(): Promise<boolean> {
  const pool = pgPool;
  if (!pool) return false;
  pgPool = null;
  pgReady = false;
  await pool.end();
  return true;
}

function isReady(): boolean {
  return pgReady && pgPool !== null;
}

async function getUserTenantId(userId: string): Promise<string> {
  if (!pgPool || !pgReady) {
    throw new TenantLookupError('NOT_READY', 'PostgreSQL not ready for tenant lookup');
  }
  try {
    // Query user with tenant join to verify tenant status in single query
    const { rows } = await queryWithRetry(
      `SELECT u.tenant_id, u.status as user_status, t.status as tenant_status
       FROM users u
       LEFT JOIN tenants t ON u.tenant_id = t.id
       WHERE u.id = $1`,
      [userId]
    );

    if (!rows.length) {
      throw new TenantLookupError('USER_NOT_FOUND', `User not found: ${userId}`);
    }

    const row = rows[0];

    if (row.user_status !== 'active') {
      throw new TenantLookupError('USER_INACTIVE', `User not active: ${userId} (status: ${row.user_status})`);
    }

    if (row.tenant_id === null || row.tenant_id === undefined) {
      throw new TenantLookupError('TENANT_MISSING', `User has no tenant_id: ${userId}`);
    }

    const tenantId = String(row.tenant_id);

    // Validate UUID format
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(tenantId)) {
      throw new TenantLookupError('INVALID_TENANT_ID', `Invalid tenant_id format: ${tenantId}`);
    }

    if (row.tenant_status !== 'active') {
      throw new TenantLookupError('TENANT_INACTIVE', `Tenant not active: ${tenantId} (status: ${row.tenant_status})`);
    }

    return tenantId;
  } catch (err) {
    if (err instanceof TenantLookupError) {
      throw err;
    }
    // Classify PG errors
    const pgError = err as Error & { code?: string };
    if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
      throw new TenantLookupError('PG_UNAVAILABLE', 'PostgreSQL connection unavailable', pgError);
    }
    throw new TenantLookupError('PG_QUERY_FAILED', 'PostgreSQL query failed', pgError);
  }
}

// ---------------------------------------------------------------- Refresh token persistence (PostgreSQL)
interface RefreshTokenRow {
  token_hash: string;
  user_id: string;
  family_id: string;
  revoked: boolean;
  used: boolean;
  expires_at: string; // ISO timestamp
  issued_at: string;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function persistRefreshToken(entry: RefreshTokenEntry): Promise<void> {
  if (!pgPool || !pgReady) { console.error('[auth-service] Cannot persist refresh token: PostgreSQL not ready'); throw new Error('PG_NOT_READY'); }
  try {
    await queryWithRetry(
      `INSERT INTO refresh_tokens (token_hash, user_id, family_id, revoked, used, expires_at, issued_at)
       VALUES ($1, $2, $3, $4, $5, to_timestamp($6), to_timestamp($7))
       ON CONFLICT (token_hash) DO UPDATE SET
         revoked = EXCLUDED.revoked,
         used = EXCLUDED.used`,
      [hashToken(entry.token), entry.userId, entry.familyId, entry.revoked, entry.used, Math.floor(entry.expiresAt / 1000), Math.floor(entry.issuedAt / 1000)]
    );
  } catch (err) {
    console.error('[auth-service] Failed to persist refresh token:', err);
    // Throw classified error so callers can handle properly (Issue D: never silently swallow DB write failures)
    throw classifyPgError(err);
  }
}

async function loadRefreshTokens(): Promise<void> {
  if (!pgPool || !pgReady) return;
  try {
    const result = await queryWithRetry(
      `SELECT token_hash, user_id, family_id, revoked, used, expires_at, issued_at
       FROM refresh_tokens
       WHERE revoked = FALSE AND used = FALSE AND expires_at > NOW()`
    );
    for (const row of result.rows as unknown as RefreshTokenRow[]) {
      // Reconstruct entry - we can't recover the actual token, only the hash
      // This is fine because we only need to validate against the hash
      const entry: RefreshTokenEntry = {
        token: row.token_hash, // Store hash as token for lookup
        userId: row.user_id,
        familyId: row.family_id,
        revoked: row.revoked,
        used: row.used,
        expiresAt: new Date(row.expires_at).getTime(),
        issuedAt: new Date(row.issued_at).getTime(),
      };
      refreshTokens.set(row.token_hash, entry);
    }
    console.log(`[auth-service] Loaded ${result.rows.length} active refresh tokens from database`);
  } catch (err) {
    console.error('[auth-service] Failed to load refresh tokens:', err);
  }
}

async function updateRefreshTokenInDb(tokenHash: string, updates: { revoked?: boolean; used?: boolean }): Promise<void> {
  if (!pgPool || !pgReady) return;
  try {
    const setClause = [];
    const params: unknown[] = [tokenHash];
    let paramIndex = 2;
    if (updates.revoked !== undefined) {
      setClause.push(`revoked = $${paramIndex++}`);
      params.push(updates.revoked);
    }
    if (updates.used !== undefined) {
      setClause.push(`used = $${paramIndex++}`);
      params.push(updates.used);
    }
    if (setClause.length === 0) return;
    await queryWithRetry(
      `UPDATE refresh_tokens SET ${setClause.join(', ')} WHERE token_hash = $1`,
      params
    );
  } catch (err) {
    console.error('[auth-service] Failed to update refresh token in DB:', err);
    // Throw classified error so callers can handle properly (Issue D: never silently swallow DB write failures)
    throw classifyPgError(err);
  }
}

async function revokeFamilyInDb(familyId: string): Promise<void> {
  if (!pgPool || !pgReady) return;
  try {
    await queryWithRetry(
      `UPDATE refresh_tokens SET revoked = TRUE WHERE family_id = $1 AND revoked = FALSE`,
      [familyId]
    );
  } catch (err) {
    console.error('[auth-service] Failed to revoke family in DB:', err);
    // Throw classified error so callers can handle properly (Issue D: never silently swallow DB write failures)
    throw classifyPgError(err);
  }
}

async function revokeAllForUserInDb(userId: string): Promise<void> {
  if (!pgPool || !pgReady) return;
  try {
    await queryWithRetry(
      `UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1 AND revoked = FALSE`,
      [userId]
    );
  } catch (err) {
    console.error('[auth-service] Failed to revoke all tokens for user in DB:', err);
    // Throw classified error so callers can handle properly (Issue D: never silently swallow DB write failures)
    throw classifyPgError(err);
  }
}

// Periodic cleanup of expired/revoked tokens
async function cleanupExpiredTokens(): Promise<void> {
  if (!pgPool || !pgReady) return;
  try {
    await queryWithRetry(
      `DELETE FROM refresh_tokens WHERE expires_at < NOW() - INTERVAL '1 day' OR (revoked = TRUE AND used = TRUE AND expires_at < NOW() - INTERVAL '1 hour')`
    );
  } catch (err) {
    console.error('[auth-service] Failed to cleanup expired tokens:', err);
  }
}

// Run cleanup every hour
setInterval(cleanupExpiredTokens, 60 * 60 * 1000).unref?.();

// ---------------------------------------------------------------- Credential store (in-memory, replaceable with DB in Phase 2)
type AccountStatus = 'active' | 'pending' | 'locked' | 'disabled';

interface Credential {
  userId: string;
  username: string;
  passwordHash: string;
  salt: string;
  role: string;
  status: AccountStatus;
  createdAt: number;
  failedAttempts: number;
  lockedUntil: number;
  emailVerified: boolean;
  email?: string;
}

const credentials = new Map<string, Credential>(); // username -> Credential
const byUserId = new Map<string, string>();        // userId -> username

function makeUserId(): string {
  return `user_${base64Url(crypto.randomBytes(12))}`;
}

async function getCredentialByUsername(username: string): Promise<Credential | null> {
  const lower = username.toLowerCase();
  if (!pgPool || !pgReady) {
    throw new TenantLookupError('NOT_READY', 'PostgreSQL not ready for credential lookup');
  }
  try {
    const { rows } = await queryWithRetry(
      `SELECT user_id, username, password_hash, salt, role, status, created_at, failed_attempts, locked_until, email_verified, email
       FROM credentials WHERE username = $1`,
      [lower]
    );
    if (rows.length > 0) {
      return rowToCredential(rows[0] as { user_id: string; username: string; password_hash: string; salt: string; role: string; status: string; created_at: number; failed_attempts?: number; locked_until?: number | null; email_verified?: boolean; email?: string | null });
    }
    return null;
  } catch (err) {
    const pgError = err as Error & { code?: string };
    if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
      throw new TenantLookupError('PG_UNAVAILABLE', 'PostgreSQL connection unavailable for credential lookup', pgError);
    }
    throw new TenantLookupError('PG_QUERY_FAILED', 'PostgreSQL query failed for credential lookup', pgError);
  }
}

async function getCredentialByUserId(userId: string): Promise<Credential | null> {
  if (!pgPool || !pgReady) {
    throw new TenantLookupError('NOT_READY', 'PostgreSQL not ready for credential lookup');
  }
  try {
    const { rows } = await queryWithRetry(
      `SELECT user_id, username, password_hash, salt, role, status, created_at, failed_attempts, locked_until, email_verified, email
       FROM credentials WHERE user_id = $1`,
      [userId]
    );
    if (rows.length > 0) {
      return rowToCredential(rows[0] as { user_id: string; username: string; password_hash: string; salt: string; role: string; status: string; created_at: number; failed_attempts?: number; locked_until?: number | null; email_verified?: boolean; email?: string | null });
    }
    return null;
  } catch (err) {
    const pgError = err as Error & { code?: string };
    if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
      throw new TenantLookupError('PG_UNAVAILABLE', 'PostgreSQL connection unavailable for credential lookup', pgError);
    }
    throw new TenantLookupError('PG_QUERY_FAILED', 'PostgreSQL query failed for credential lookup', pgError);
  }
}

async function createCredential(username: string, password: string, role: string, email?: string): Promise<Credential> {
  const userId = makeUserId();
  const { salt, hash } = hashPassword(password);
  const now = Date.now();
  const credential: Credential = {
    userId,
    username: username.toLowerCase(),
    passwordHash: hash,
    salt,
    role,
    status: 'pending', // not active until email verified
    createdAt: now,
    failedAttempts: 0,
    lockedUntil: 0,
    emailVerified: false,
    email,
  };

  if (!pgPool || !pgReady) {
    throw new TenantLookupError('NOT_READY', 'PostgreSQL not ready for credential creation');
  }

  try {
    await queryWithRetry(
      `INSERT INTO credentials (user_id, username, password_hash, salt, role, status, email_verified, email, failed_attempts, credential_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1)
       ON CONFLICT (username) DO UPDATE SET
         password_hash = EXCLUDED.password_hash,
         salt = EXCLUDED.salt,
         role = EXCLUDED.role,
         status = EXCLUDED.status,
         email_verified = EXCLUDED.email_verified,
         email = EXCLUDED.email,
         failed_attempts = EXCLUDED.failed_attempts,
         updated_at = now()
      `,
      [
        credential.userId,
        credential.username,
        credential.passwordHash,
        credential.salt,
        credential.role,
        credential.status,
        credential.emailVerified ?? false,
        credential.email ?? null,
        credential.failedAttempts ?? 0,
      ]
    );
  } catch (err) {
    const pgError = err as Error & { code?: string };
    if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
      throw new TenantLookupError('PG_UNAVAILABLE', 'PostgreSQL connection unavailable for credential creation', pgError);
    }
    if (pgError.code === '23505') { // unique_violation
      throw new TenantLookupError('CONFLICT', 'Username already exists', pgError);
    }
    throw new TenantLookupError('PG_QUERY_FAILED', 'PostgreSQL query failed for credential creation', pgError);
  }

  // Only add to in-memory maps after successful DB persistence
  credentials.set(credential.username, credential);
  byUserId.set(userId, credential.username);

  return credential;
}

async function setPasswordHash(credential: Credential, password: string): Promise<void> {
  const { salt, hash } = hashPassword(password);
  credential.salt = salt;
  credential.passwordHash = hash;

  if (!pgPool || !pgReady) {
    throw new TenantLookupError('NOT_READY', 'PostgreSQL not ready for password update');
  }

  try {
    await queryWithRetry(
      `UPDATE credentials SET password_hash = $1, salt = $2, updated_at = now() WHERE username = $3`,
      [hash, salt, credential.username]
    );
  } catch (err) {
    const pgError = err as Error & { code?: string };
    if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
      throw new TenantLookupError('PG_UNAVAILABLE', 'PostgreSQL connection unavailable for password update', pgError);
    }
    throw new TenantLookupError('PG_QUERY_FAILED', 'PostgreSQL query failed for password update', pgError);
  }
}

function rowToCredential(row: {
  user_id: string;
  username: string;
  password_hash: string;
  salt: string;
  role: string;
  status: string;
  created_at: number;
  failed_attempts?: number;
  locked_until?: number | null;
  email_verified?: boolean;
  email?: string | null;
}): Credential {
  return {
    userId: row.user_id,
    username: row.username,
    passwordHash: row.password_hash,
    salt: row.salt,
    role: row.role,
    status: (row.status ?? 'active') as Credential['status'],
    createdAt: row.created_at ?? Date.now(),
    failedAttempts: row.failed_attempts ?? 0,
    lockedUntil: row.locked_until ?? 0,
    emailVerified: row.email_verified ?? false,
    email: row.email ?? undefined,
  };
}

async function validateCredentials(username: string, password: string): Promise<{
  ok: boolean;
  userId?: string;
  role?: string;
  tenantId?: string;
  status?: AccountStatus;
  emailVerified?: boolean;
  lockedUntil?: number;
  error?: string;
  tenantLookupErrorCode?: TenantLookupErrorCode;
}> {
  if (!username || !password) return { ok: false, error: 'missing credentials' };
  const credential = await getCredentialByUsername(username);
  if (!credential) return { ok: false, error: 'invalid credentials' };

  // Account-level status gates (checked before password so locked/disabled accounts fail fast).
  if (credential.status === 'disabled') {
    return { ok: false, error: 'account disabled', userId: credential.userId, status: 'disabled' };
  }
  if (credential.status === 'locked') {
    return { ok: false, error: 'account locked', userId: credential.userId, status: 'locked', lockedUntil: credential.lockedUntil };
  }
  if (!credential.emailVerified || credential.status === 'pending') {
    return { ok: false, error: 'email not verified', userId: credential.userId, status: credential.status, emailVerified: false };
  }

  const passwordOk = verifyPassword(password, credential.salt, credential.passwordHash);
  if (!passwordOk) {
    credential.failedAttempts += 1;
    // Persist failed-attempt increment to PostgreSQL (source of truth); fail closed on DB error.
    try {
      await queryWithRetry(
        `UPDATE credentials SET failed_attempts = $1, updated_at = now() WHERE username = $2`,
        [credential.failedAttempts, credential.username]
      );
    } catch (err) {
      const pgError = err as Error & { code?: string };
      if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
        throw new TenantLookupError('PG_UNAVAILABLE', 'PostgreSQL connection unavailable for failed-attempt update', pgError);
      }
      throw new TenantLookupError('PG_QUERY_FAILED', 'PostgreSQL query failed for failed-attempt update', pgError);
    }
    return { ok: false, error: 'invalid credentials', userId: credential.userId };
  }

  // Successful auth: reset failure tracking.
  credential.failedAttempts = 0;
  credential.lockedUntil = 0;
  if (credential.status !== 'active') credential.status = 'active';

  try {
    await queryWithRetry(
      `UPDATE credentials SET failed_attempts = $1, locked_until = NULL, status = $2, updated_at = now() WHERE username = $3`,
      [0, credential.status, credential.username]
    );
  } catch (err) {
    const pgError = err as Error & { code?: string };
    if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
      throw new TenantLookupError('PG_UNAVAILABLE', 'PostgreSQL connection unavailable for successful-auth reset', pgError);
    }
    throw new TenantLookupError('PG_QUERY_FAILED', 'PostgreSQL query failed for successful-auth reset', pgError);
  }

  // Look up tenantId from authoritative database (never trust in-memory or client-provided value)
  // Fail closed: any tenant lookup error results in auth failure
  let tenantId: string;
  try {
    tenantId = await getUserTenantId(credential.userId);
  } catch (err) {
    if (err instanceof TenantLookupError) {
      logSecurityEvent('login_tenant_lookup_failed', {
        userId: credential.userId,
        username,
        ip: 'unknown', // ip not available here, will be added by caller
        correlationId: 'unknown',
        detail: { code: err.code, message: err.message }
      });
      return {
        ok: false,
        error: 'tenant lookup failed',
        userId: credential.userId,
        tenantLookupErrorCode: err.code
      };
    }
    // Unexpected error - fail closed
    logSecurityEvent('login_tenant_lookup_unexpected_error', {
      userId: credential.userId,
      username,
      ip: 'unknown',
      correlationId: 'unknown',
      detail: { error: String(err) }
    });
    return { ok: false, error: 'internal auth failure', userId: credential.userId, tenantLookupErrorCode: 'INTERNAL_AUTH_FAILURE' };
  }

  return {
    ok: true,
    userId: credential.userId,
    role: credential.role,
    tenantId,
    status: credential.status,
    emailVerified: credential.emailVerified,
  };
}

// ---------------------------------------------------------------- Brute-force protection (fixed window, per IP + per username)
interface BfEntry { count: number; windowStart: number; lockedUntil: number; }
const ipBruteForce = new Map<string, BfEntry>();
const usernameBruteForce = new Map<string, BfEntry>();

function bfCheck(key: string, store: Map<string, BfEntry>): { allowed: boolean; remaining: number; retryAfter?: number; lockedUntil?: number } {
  const now = Date.now();
  let e = store.get(key);
  if (!e || now >= e.windowStart + BF_WINDOW_MS) {
    e = { count: 0, windowStart: now, lockedUntil: 0 };
    store.set(key, e);
  }
  if (now < e.lockedUntil) {
    return { allowed: false, remaining: 0, retryAfter: Math.ceil((e.lockedUntil - now) / 1000), lockedUntil: e.lockedUntil };
  }
  e.count += 1;
  const remaining = Math.max(0, BF_MAX_ATTEMPTS - e.count);
  if (e.count > BF_MAX_ATTEMPTS) {
    e.lockedUntil = now + BF_LOCKOUT_MS;
    return { allowed: false, remaining: 0, retryAfter: Math.ceil(BF_LOCKOUT_MS / 1000), lockedUntil: e.lockedUntil };
  }
  return { allowed: true, remaining };
}

function bfRecordFailure(key: string, store: Map<string, BfEntry>): void {
  const now = Date.now();
  let e = store.get(key);
  if (!e || now >= e.windowStart + BF_WINDOW_MS) {
    e = { count: 0, windowStart: now, lockedUntil: 0 };
    store.set(key, e);
  }
  e.count += 1;
  if (e.count > BF_MAX_ATTEMPTS) {
    e.lockedUntil = now + BF_LOCKOUT_MS;
  }
}

function bfReset(key: string, store: Map<string, BfEntry>): void {
  store.delete(key);
}

// ---------------------------------------------------------------- Refresh token lifecycle (rotation + reuse detection + revocation)
interface RefreshTokenEntry {
  token: string;
  userId: string;
  familyId: string;
  revoked: boolean;
  used: boolean;
  expiresAt: number;
  issuedAt: number;
}
const refreshTokens = new Map<string, RefreshTokenEntry>(); // token -> entry

function makeRefreshToken(userId: string, familyId?: string): { token: string; familyId: string; entry: RefreshTokenEntry } {
  const token = base64Url(crypto.randomBytes(32));
  // Rotation preserves the family id so a reused rotated token revokes the whole family.
  const fid = familyId ?? base64Url(crypto.randomBytes(16));
  const now = Date.now();
  const entry: RefreshTokenEntry = {
    token,
    userId,
    familyId: fid,
    revoked: false,
    used: false,
    expiresAt: now + JWT_REFRESH_TTL_SECONDS * 1000,
    issuedAt: now,
  };
  refreshTokens.set(token, entry);
  // Persist to PostgreSQL for cross-restart persistence
  persistRefreshToken(entry);
  return { token, familyId: fid, entry };
}

function revokeToken(token: string): void {
  // Try lookup by plain token first, then by hash (for persisted tokens)
  let entry = refreshTokens.get(token);
  if (!entry) {
    entry = refreshTokens.get(hashToken(token));
  }
  if (entry) {
    entry.revoked = true;
    // Persist revocation to PostgreSQL
    updateRefreshTokenInDb(hashToken(token), { revoked: true });
  }
}

function revokeFamily(familyId: string): void {
  for (const entry of refreshTokens.values()) {
    if (entry.familyId === familyId) entry.revoked = true;
  }
  // Persist family revocation to PostgreSQL
  revokeFamilyInDb(familyId);
}

function revokeAllForUser(userId: string): void {
  for (const entry of refreshTokens.values()) {
    if (entry.userId === userId) entry.revoked = true;
  }
  // Persist user revocation to PostgreSQL
  revokeAllForUserInDb(userId);
}

// ---------------------------------------------------------------- Single-use expiring tokens (password reset / email verification)
interface OneTimeToken {
  token: string;
  userId: string;
  used: boolean;
  expiresAt: number;
}
const resetTokens = new Map<string, OneTimeToken>();   // token -> entry
const verifyTokens = new Map<string, OneTimeToken>();  // token -> entry

function makeOneTimeToken(store: Map<string, OneTimeToken>, userId: string, ttlSeconds: number): string {
  const token = base64Url(crypto.randomBytes(32));
  store.set(token, { token, userId, used: false, expiresAt: Date.now() + ttlSeconds * 1000 });
  return token;
}

function consumeOneTimeToken(store: Map<string, OneTimeToken>, token: string): OneTimeToken | null {
  const entry = store.get(token);
  if (!entry) return null;
  if (entry.used) return null;
  if (Date.now() >= entry.expiresAt) return null;
  entry.used = true;
  return entry;
}

// ---------------------------------------------------------------- Security event logging (structured, stdout JSON)
interface SecurityEvent {
  ts: string;
  event: string;
  userId?: string;
  username?: string;
  ip?: string;
  correlationId?: string;
  detail?: Record<string, unknown>;
}
const securityLog: SecurityEvent[] = [];
const MAX_SECURITY_LOG = 1000;

function logSecurityEvent(event: string, fields: { userId?: string; username?: string; ip?: string; correlationId?: string; detail?: Record<string, unknown> } = {}): void {
  const entry: SecurityEvent = {
    ts: new Date().toISOString(),
    event,
    ...fields,
  };
  securityLog.push(entry);
  if (securityLog.length > MAX_SECURITY_LOG) securityLog.shift();
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ level: 'security', service: SERVICE, ...entry }));
}

// ---------------------------------------------------------------- Response helpers
function getCorrelationId(req: http.IncomingMessage): string {
  const h = req.headers['x-correlation-id'];
  if (typeof h === 'string' && h.trim() !== '') return h.trim();
  if (Array.isArray(h) && h.length > 0 && h[0].trim() !== '') return h[0].trim();
  return crypto.randomUUID();
}

function json(res: http.ServerResponse, status: number, body: unknown, correlationId?: string): void {
  if (correlationId) res.setHeader('X-Correlation-Id', correlationId);
  res.setHeader('Content-Type', 'application/json');
  res.writeHead(status);
  res.end(JSON.stringify(body));
}

function errorJson(res: http.ServerResponse, status: number, code: string, message: string, correlationId?: string, headers?: Record<string, string>): void {
  if (correlationId) res.setHeader('X-Correlation-Id', correlationId);
  res.setHeader('Content-Type', 'application/json');
  if (headers) for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.writeHead(status);
  res.end(JSON.stringify({ error: { code, message, correlationId } }));
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) { resolve({}); return; }
      try { resolve(JSON.parse(raw) as Record<string, unknown>); }
      catch (e) { reject(new Error('invalid json body')); }
    });
    req.on('error', reject);
  });
}

function extractBearerToken(req: http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (Array.isArray(auth)) {
    const b = auth.find((a) => typeof a === 'string' && a.startsWith('Bearer '));
    if (b) return b.slice(7).trim();
  }
  return null;
}

function clientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0]?.trim() ?? 'unknown';
  if (Array.isArray(fwd) && fwd[0]) return String(fwd[0]).split(',')[0].trim() ?? 'unknown';
  return req.socket?.remoteAddress ?? 'unknown';
}

// ---------------------------------------------------------------- Route handlers
async function handleHealth(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  json(res, 200, { status: 'ok', service: SERVICE, version: VERSION, timestamp: new Date().toISOString() }, getCorrelationId(req));
}

// POST /api/v1/auth/register
async function handleRegister(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const correlationId = getCorrelationId(req);
  const ip = clientIp(req);
  let body: Record<string, unknown>;
  try { body = await readBody(req); } catch { errorJson(res, 400, 'INVALID_REQUEST', 'invalid JSON body', correlationId); return; }
  const username = String(body.username ?? '').trim();
  const password = String(body.password ?? '');
  // SECURITY: Server-side role enforcement - ignore client-provided role, default to 'Customer'
  const role = 'Customer';
  const email = String(body.email ?? '').trim() || undefined;
  // Allow optional tenantId for admin-created users (must be valid UUID if provided)
  const tenantIdInput = String(body.tenantId ?? '').trim() || DEFAULT_TENANT_ID;

  if (!username || !password) { errorJson(res, 400, 'INVALID_REQUEST', 'username and password required', correlationId); return; }
  const existing = await getCredentialByUsername(username);
  if (existing) { errorJson(res, 409, 'CONFLICT', 'username already exists', correlationId); return; }
  if (password.length < 8) { errorJson(res, 400, 'INVALID_REQUEST', 'password must be at least 8 characters', correlationId); return; }
  if (!tenantIdInput) { errorJson(res, 400, 'INVALID_REQUEST', 'tenantId required (set DEFAULT_TENANT_ID or provide in request)', correlationId); return; }

  // Validate tenant ID format (UUID)
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(tenantIdInput)) {
    errorJson(res, 400, 'INVALID_REQUEST', 'invalid tenantId format', correlationId);
    return;
  }

  // Readiness gate: block registration if PostgreSQL not ready
  if (!isReady()) {
    logSecurityEvent('registration_not_ready', { username, ip, correlationId, detail: { reason: 'PostgreSQL not ready' } });
    errorJson(res, 503, 'SERVICE_UNAVAILABLE', 'registration service not ready', correlationId);
    return;
  }

  // ATOMIC REGISTRATION TRANSACTION (Issue A)
  // Use a dedicated client from the pool for the transaction
  const client = await pgPool!.connect();
  let credential: Credential;
  try {
    await client.query('BEGIN');

    // 1. Verify tenant exists and is active (with FOR UPDATE to prevent race)
    const tenantResult = await client.query(
      'SELECT id, status FROM tenants WHERE id = $1 FOR UPDATE',
      [tenantIdInput]
    );
    if (tenantResult.rows.length === 0) {
      await client.query('ROLLBACK');
      errorJson(res, 400, 'INVALID_REQUEST', 'tenant not found', correlationId);
      return;
    }
    if (tenantResult.rows[0].status !== 'active') {
      await client.query('ROLLBACK');
      errorJson(res, 403, 'TENANT_INACTIVE', 'tenant is not active', correlationId);
      return;
    }
    const tenantId = tenantResult.rows[0].id;

    // 2. Create user (unique constraint on email+tenant_id prevents duplicates - Issue C)
    const userId = makeUserId();
    const { salt, hash } = hashPassword(password);
    const now = Math.floor(Date.now() / 1000);

    // Insert credential within the same transaction
    await client.query(
      `INSERT INTO credentials (user_id, username, password_hash, salt, role, status, email_verified, email, failed_attempts, credential_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1)`,
      [userId, username.toLowerCase(), hash, salt, role, 'pending', false, email ?? null, 0]
    );

    const userResult = await client.query(
      `INSERT INTO users (id, tenant_id, email, name, role, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7), to_timestamp($7))
       RETURNING id, email, name, role, tenant_id, status, created_at`,
      [userId, tenantId, email ?? null, username, role, 'pending', now]
    );

    await client.query('COMMIT');

    // Build credential object after successful commit
    credential = {
      userId,
      username: username.toLowerCase(),
      passwordHash: hash,
      salt,
      role,
      status: 'pending',
      createdAt: now * 1000,
      failedAttempts: 0,
      lockedUntil: 0,
      emailVerified: false,
      email,
    };

    // Add to in-memory maps after successful DB persistence
    credentials.set(credential.username, credential);
    byUserId.set(userId, credential.username);

    // Only after successful commit: return 201 and issue verification token
    const verifyToken = makeOneTimeToken(verifyTokens, credential.userId, JWT_VERIFY_TTL_SECONDS);
    logSecurityEvent('account_registered', { userId: credential.userId, username: credential.username, ip, correlationId, detail: { role, emailVerified: false, tenantId } });
    json(res, 201, {
      user: {
        id: userResult.rows[0].id,
        username: credential.username,
        role: userResult.rows[0].role,
        status: userResult.rows[0].status,
        emailVerified: credential.emailVerified,
        tenantId: userResult.rows[0].tenant_id
      },
      verifyToken, // dev-only: in production this is delivered out-of-band via email
      message: 'registration complete; verify email to activate account',
    }, correlationId);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {}); // Best effort rollback

    // Classify and map database write errors (Issue D)
    const dbError = classifyPgError(err);
    const httpError = mapDbWriteErrorToHttp(dbError);

    logSecurityEvent('registration_failed', {
      username,
      ip,
      correlationId,
      detail: {
        errorCode: dbError.code,
        pgCode: dbError.pgCode,
        constraint: dbError.constraint,
        message: dbError.message
      }
    });

    errorJson(res, httpError.status, httpError.code, httpError.message, correlationId);
    return;
  } finally {
    client.release();
  }
}

// POST /api/v1/auth/login
async function handleLogin(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const correlationId = getCorrelationId(req);
  const ip = clientIp(req);
  let body: Record<string, unknown>;
  try { body = await readBody(req); } catch { errorJson(res, 400, 'INVALID_REQUEST', 'invalid JSON body', correlationId); return; }
  const username = String(body.username ?? '').trim();
  const password = String(body.password ?? '');

  // Readiness gate: block login if PostgreSQL not verified
  if (!isReady()) {
    logSecurityEvent('login_not_ready', { ip, username, correlationId, detail: { reason: 'PostgreSQL not ready' } });
    errorJson(res, 503, 'SERVICE_UNAVAILABLE', 'authentication service not ready', correlationId);
    return;
  }

  // Brute-force gate per IP + per username (checked before credential lookup to avoid user enumeration via timing).
  const ipCheck = bfCheck(`ip:${ip}`, ipBruteForce);
  const userCheck = bfCheck(`user:${username}`, usernameBruteForce);
  if (!ipCheck.allowed || !userCheck.allowed) {
    const retryAfter = Math.max(ipCheck.retryAfter ?? 0, userCheck.retryAfter ?? 0);
    logSecurityEvent('brute_force_locked', { ip, username, correlationId, detail: { ipLocked: !ipCheck.allowed, userLocked: !userCheck.allowed } });
    errorJson(res, 429, 'RATE_LIMITED', 'too many login attempts; try again later', correlationId, { 'Retry-After': String(retryAfter ?? 60) });
    return;
  }

  const result = await validateCredentials(username, password);
  if (!result.ok) {
    // Record failure for both IP and username (invalid password or missing user both count).
    bfRecordFailure(`ip:${ip}`, ipBruteForce);
    bfRecordFailure(`user:${username}`, usernameBruteForce);
    const detail: Record<string, unknown> = { ip, username };
    if (result.userId) detail.userId = result.userId;
    if (result.status) detail.status = result.status;
    if (result.emailVerified !== undefined) detail.emailVerified = result.emailVerified;
    let code = 'UNAUTHORIZED';
    let status = 401;
    if (result.status === 'disabled') { code = 'ACCOUNT_DISABLED'; status = 403; }
    else if (result.status === 'locked') { code = 'ACCOUNT_LOCKED'; status = 403; }
    else if (result.error === 'email not verified') { code = 'EMAIL_NOT_VERIFIED'; status = 403; }
    logSecurityEvent('login_failed', { ip, username, userId: result.userId, correlationId, detail });
    errorJson(res, status, code, result.error ?? 'invalid credentials', correlationId);
    return;
  }

  // Success: reset brute-force tracking, issue access + refresh tokens.
  bfReset(`ip:${ip}`, ipBruteForce);
  bfReset(`user:${username}`, usernameBruteForce);
  const { token: refreshToken, familyId } = makeRefreshToken(result.userId!);
  const accessToken = signJwt({ sub: result.userId, role: result.role, tenantId: result.tenantId });
  logSecurityEvent('login_success', { userId: result.userId, username, ip, correlationId, detail: { role: result.role, tenantId: result.tenantId, familyId } });
  json(res, 200, {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: 'Bearer',
    expires_in: JWT_TTL_SECONDS,
    user: { id: result.userId, username, role: result.role, tenantId: result.tenantId },
  }, correlationId);
}

// POST /api/v1/auth/logout
async function handleLogout(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const correlationId = getCorrelationId(req);
  const ip = clientIp(req);
  let body: Record<string, unknown>;
  try { body = await readBody(req); } catch { errorJson(res, 400, 'INVALID_REQUEST', 'invalid JSON body', correlationId); return; }
  const refreshToken = String(body.refresh_token ?? '');
  const token = extractBearerToken(req);
  let userId: string | undefined;
  if (token) {
    const vr = verifyJwt(token);
    if (vr.valid && vr.payload?.sub) userId = vr.payload.sub;
  }
  if (refreshToken) revokeToken(refreshToken);
  if (userId) revokeAllForUser(userId);
  logSecurityEvent('logout', { userId, ip, correlationId, detail: { refreshTokenRevoked: Boolean(refreshToken) } });
  json(res, 200, { status: 'logged out' }, correlationId);
}

// POST /api/v1/auth/refresh
async function handleRefresh(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const correlationId = getCorrelationId(req);
  const ip = clientIp(req);
  let body: Record<string, unknown>;
  try { body = await readBody(req); } catch { errorJson(res, 400, 'INVALID_REQUEST', 'invalid JSON body', correlationId); return; }
  const refreshToken = String(body.refresh_token ?? '');
  if (!refreshToken) { errorJson(res, 400, 'INVALID_REQUEST', 'refresh_token required', correlationId); return; }

  // Readiness gate: block refresh if PostgreSQL not verified
  if (!isReady()) {
    logSecurityEvent('refresh_not_ready', { ip, correlationId, detail: { reason: 'PostgreSQL not ready' } });
    errorJson(res, 503, 'SERVICE_UNAVAILABLE', 'authentication service not ready', correlationId);
    return;
  }

  const tokenHash = hashToken(refreshToken);

  // ATOMIC REFRESH TOKEN ROTATION (Issue B)
  // Use a conditional UPDATE that atomically:
  // 1. Checks token exists AND not used AND not revoked AND not expired
  // 2. Marks it as used AND records the new token hash it was replaced by
  // 3. Returns the token data (user_id, family_id, expires_at)
  // This prevents race conditions where two concurrent requests could both consume the same token.
  let rotationResult: { rows: Record<string, unknown>[] } | null = null;
  let newTokenHash: string | null = null;

  try {
    // Generate new refresh token first
    const newRefreshToken = base64Url(crypto.randomBytes(32));
    newTokenHash = hashToken(newRefreshToken);

    // Atomic rotation using conditional UPDATE with RETURNING
    // This is the critical section - only ONE request can succeed
    rotationResult = await queryWithRetry(
      `UPDATE refresh_tokens
       SET used = TRUE,
           replaced_by_token_hash = $1,
           updated_at = NOW()
       WHERE token_hash = $2
         AND used = FALSE
         AND revoked = FALSE
         AND expires_at > NOW()
       RETURNING user_id, family_id, expires_at`,
      [newTokenHash, tokenHash]
    );

    // If atomic rotation succeeded, we have the user_id and family_id from DB
    if (rotationResult && rotationResult.rows.length > 0) {
      const firstRow = rotationResult.rows[0] as Record<string, unknown>;
      const dbUserId = String(firstRow.user_id);
      const dbFamilyId = String(firstRow.family_id);

      // Verify account status from in-memory credential store (fast path)
      const credential = await getCredentialByUserId(dbUserId);
      if (!credential || credential.status === 'disabled' || credential.status === 'locked') {
        // Revoke the entire family in DB since account is ineligible
        await queryWithRetry(
          `UPDATE refresh_tokens SET revoked = TRUE WHERE family_id = $1 AND revoked = FALSE`,
          [dbFamilyId]
        ).catch(() => {});
        logSecurityEvent('refresh_account_ineligible', { userId: dbUserId, ip, correlationId, detail: { status: credential?.status, familyId: dbFamilyId } });
        errorJson(res, 401, 'UNAUTHORIZED', 'account not eligible for refresh', correlationId);
        return;
      }

      // Look up current tenantId from authoritative database
      let tenantId: string;
      try {
        tenantId = await getUserTenantId(dbUserId);
      } catch (err) {
        if (err instanceof TenantLookupError) {
          logSecurityEvent('refresh_tenant_lookup_failed', { userId: dbUserId, ip, correlationId, detail: { code: err.code, message: err.message } });
          // Revoke the new token we just tried to issue
          await updateRefreshTokenInDb(newTokenHash, { revoked: true }).catch(() => {});
          const errorMap: Record<TenantLookupErrorCode, { status: number; code: string; message: string }> = {
            'NOT_READY': { status: 503, code: 'SERVICE_UNAVAILABLE', message: 'authentication service not ready' },
            'PG_UNAVAILABLE': { status: 503, code: 'SERVICE_UNAVAILABLE', message: 'tenant lookup unavailable' },
            'PG_QUERY_FAILED': { status: 500, code: 'INTERNAL_ERROR', message: 'tenant lookup failed' },
            'USER_NOT_FOUND': { status: 401, code: 'UNAUTHORIZED', message: 'user not found' },
            'USER_INACTIVE': { status: 403, code: 'ACCOUNT_INACTIVE', message: 'account inactive' },
            'TENANT_MISSING': { status: 403, code: 'TENANT_MISSING', message: 'tenant assignment missing' },
            'TENANT_INACTIVE': { status: 403, code: 'TENANT_INACTIVE', message: 'tenant inactive' },
            'INVALID_TENANT_ID': { status: 500, code: 'INTERNAL_ERROR', message: 'invalid tenant configuration' },
            'INTERNAL_AUTH_FAILURE': { status: 500, code: 'INTERNAL_ERROR', message: 'internal authentication failure' },
            'CONFLICT': { status: 409, code: 'CONFLICT', message: 'conflict' },
          };
          const mapped = errorMap[err.code] || { status: 500, code: 'INTERNAL_ERROR', message: 'internal authentication failure' };
          errorJson(res, mapped.status, mapped.code, mapped.message, correlationId);
          return;
        }
        throw err;
      }

      // Persist the new refresh token (using the SAME family_id from rotated token)
      const now = Date.now();
      const newEntry: RefreshTokenEntry = {
        token: newRefreshToken,
        userId: dbUserId,
        familyId: dbFamilyId,
        revoked: false,
        used: false,
        expiresAt: now + JWT_REFRESH_TTL_SECONDS * 1000,
        issuedAt: now,
      };

      try {
        await persistRefreshToken(newEntry);
        // Also update in-memory cache
        refreshTokens.set(newRefreshToken, newEntry);
        const oldEntry = refreshTokens.get(refreshToken) ?? refreshTokens.get(tokenHash);
        if (oldEntry) oldEntry.used = true;

        const accessToken = signJwt({ sub: dbUserId, role: credential.role, tenantId });
        logSecurityEvent('refresh_rotated', { userId: dbUserId, ip, correlationId, detail: { familyId: dbFamilyId, tenantId, newTokenHash } });
        json(res, 200, {
          access_token: accessToken,
          refresh_token: newRefreshToken,
          token_type: 'Bearer',
          expires_in: JWT_TTL_SECONDS,
        }, correlationId);
        return;
      } catch (err) {
        const dbError = classifyPgError(err);
        const httpError = mapDbWriteErrorToHttp(dbError);
        logSecurityEvent('refresh_new_token_persist_failed', { userId: dbUserId, ip, correlationId, detail: { errorCode: dbError.code, message: dbError.message } });
        errorJson(res, httpError.status, httpError.code, httpError.message, correlationId);
        return;
      }
    }
  } catch (err) {
    const dbError = classifyPgError(err);
    const httpError = mapDbWriteErrorToHttp(dbError);
    logSecurityEvent('refresh_rotation_db_error', { ip, correlationId, detail: { errorCode: dbError.code, message: dbError.message } });
    errorJson(res, httpError.status, httpError.code, httpError.message, correlationId);
    return;
  }

  // If rotationResult was empty (0 rows updated), token was invalid, revoked, used, or expired.
  // Check in-memory entry for specific error reason
  let entry = refreshTokens.get(refreshToken) ?? refreshTokens.get(tokenHash);

  if (entry) {
    if (entry.revoked) {
      revokeFamily(entry.familyId);
      logSecurityEvent('refresh_revoked_token_reuse', { userId: entry.userId, ip, correlationId, detail: { familyId: entry.familyId } });
      errorJson(res, 401, 'REFRESH_REVOKED', 'refresh token revoked; family revoked', correlationId);
      return;
    }
    if (entry.used) {
      revokeFamily(entry.familyId);
      logSecurityEvent('refresh_used_token_reuse', { userId: entry.userId, ip, correlationId, detail: { familyId: entry.familyId } });
      errorJson(res, 401, 'REFRESH_REUSE_DETECTED', 'refresh token reuse detected; family revoked', correlationId);
      return;
    }
    if (Date.now() >= entry.expiresAt) {
      entry.revoked = true;
      logSecurityEvent('refresh_expired', { userId: entry.userId, ip, correlationId });
      errorJson(res, 401, 'TOKEN_EXPIRED', 'refresh token expired', correlationId);
      return;
    }
  }

  logSecurityEvent('refresh_invalid_token', { ip, correlationId, detail: { reason: 'token not found or already consumed' } });
  errorJson(res, 401, 'UNAUTHORIZED', 'invalid refresh token', correlationId);
}
async function handleJwks(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  json(res, 200, getJwks(), getCorrelationId(req));
}

// POST /api/v1/auth/introspect (RFC 7662 profile)
async function handleIntrospect(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const correlationId = getCorrelationId(req);
  let body: Record<string, unknown>;
  try { body = await readBody(req); } catch { errorJson(res, 400, 'INVALID_REQUEST', 'invalid JSON body', correlationId); return; }
  const token = String(body.token ?? '');
  if (!token) { errorJson(res, 400, 'INVALID_REQUEST', 'token required', correlationId); return; }
  const result = verifyJwt(token);
  if (!result.valid) {
    json(res, 200, { active: false, scope: [], token_type: 'Bearer' }, correlationId);
    return;
  }
  const role = result.payload?.role ? [result.payload.role] : [];
  json(res, 200, { active: true, scope: role, token_type: 'Bearer', sub: result.payload!.sub, iss: result.payload!.iss, tenantId: result.payload!.tenantId }, correlationId);
}

// POST /api/v1/auth/forgot-password
async function handleForgotPassword(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const correlationId = getCorrelationId(req);
  const ip = clientIp(req);
  let body: Record<string, unknown>;
  try { body = await readBody(req); } catch { errorJson(res, 400, 'INVALID_REQUEST', 'invalid JSON body', correlationId); return; }
  const username = String(body.username ?? '').trim();
  // Provider-neutral: always return success to avoid user enumeration. Token only created if user exists.
  try {
    const credential = await getCredentialByUsername(username);
    if (credential && credential.status !== 'disabled') {
      const resetToken = makeOneTimeToken(resetTokens, credential.userId, JWT_RESET_TTL_SECONDS);
      // Provider-neutral: reset email would be sent here; token logged for dev retrieval.
      logSecurityEvent('password_reset_requested', { userId: credential.userId, username, ip, correlationId });
    } else {
      logSecurityEvent('password_reset_requested_unknown_user', { username, ip, correlationId });
    }
  } catch (err) {
    // Fail closed: PostgreSQL unavailable = no token issued, but still return generic success
    logSecurityEvent('password_reset_requested_db_error', { username, ip, correlationId, detail: { error: String(err) } });
  }
  json(res, 200, { message: 'if the account exists, a password-reset token has been issued' }, correlationId);
}

// POST /api/v1/auth/reset-password
async function handleResetPassword(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const correlationId = getCorrelationId(req);
  const ip = clientIp(req);
  let body: Record<string, unknown>;
  try { body = await readBody(req); } catch { errorJson(res, 400, 'INVALID_REQUEST', 'invalid JSON body', correlationId); return; }
  const token = String(body.token ?? '');
  const newPassword = String(body.password ?? '');
  if (!token || !newPassword) { errorJson(res, 400, 'INVALID_REQUEST', 'token and password required', correlationId); return; }
  if (newPassword.length < 8) { errorJson(res, 400, 'INVALID_REQUEST', 'password must be at least 8 characters', correlationId); return; }

  const entry = consumeOneTimeToken(resetTokens, token);
  if (!entry) { errorJson(res, 400, 'INVALID_TOKEN', 'invalid or expired reset token', correlationId); return; }

  try {
    const credential = await getCredentialByUserId(entry.userId);
    if (!credential) { errorJson(res, 400, 'INVALID_TOKEN', 'reset token user not found', correlationId); return; }
    await setPasswordHash(credential, newPassword);

    // Persist emailVerified and status changes to PostgreSQL
    await queryWithRetry(
      `UPDATE credentials SET email_verified = $1, status = $2, failed_attempts = $3, locked_until = NULL, updated_at = now() WHERE username = $4`,
      [true, 'active', 0, credential.username]
    );

    credential.emailVerified = true;
    credential.status = 'active';
    credential.failedAttempts = 0;
    credential.lockedUntil = 0;
    revokeAllForUser(entry.userId); // invalidate all sessions on password change
    logSecurityEvent('password_reset_completed', { userId: entry.userId, username: credential.username, ip, correlationId });
    json(res, 200, { message: 'password reset complete; all sessions revoked' }, correlationId);
  } catch (err) {
    const pgError = err as Error & { code?: string };
    if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
      logSecurityEvent('password_reset_failed_pg_unavailable', { userId: entry.userId, ip, correlationId });
      errorJson(res, 503, 'SERVICE_UNAVAILABLE', 'database unavailable', correlationId);
      return;
    }
    throw err;
  }
}

// GET /api/v1/auth/verify-email?token=...
async function handleVerifyEmail(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const correlationId = getCorrelationId(req);
  const ip = clientIp(req);
  const url = req.url ?? '/';
  const token = new URL(url, 'http://localhost').searchParams.get('token') ?? '';
  if (!token) { errorJson(res, 400, 'INVALID_REQUEST', 'token required', correlationId); return; }

  const entry = consumeOneTimeToken(verifyTokens, token);
  if (!entry) { errorJson(res, 400, 'INVALID_TOKEN', 'invalid or expired verification token', correlationId); return; }

  try {
    const credential = await getCredentialByUserId(entry.userId);
    if (!credential) { errorJson(res, 400, 'INVALID_TOKEN', 'verification token user not found', correlationId); return; }

    // Persist emailVerified and status changes to PostgreSQL
    await queryWithRetry(
      `UPDATE credentials SET email_verified = $1, status = $2, updated_at = now() WHERE username = $3`,
      [true, 'active', credential.username]
    );

    credential.emailVerified = true;
    credential.status = 'active';
    logSecurityEvent('email_verified', { userId: entry.userId, username: credential.username, ip, correlationId });
    json(res, 200, { message: 'email verified; account activated' }, correlationId);
  } catch (err) {
    const pgError = err as Error & { code?: string };
    if (pgError.code === 'ECONNREFUSED' || pgError.code === 'ENOTFOUND' || pgError.code === 'ETIMEDOUT') {
      logSecurityEvent('email_verification_failed_pg_unavailable', { userId: entry.userId, ip, correlationId });
      errorJson(res, 503, 'SERVICE_UNAVAILABLE', 'database unavailable', correlationId);
      return;
    }
    throw err;
  }
}

// GET /api/v1/auth/account/:userId
async function handleAccountStatus(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const correlationId = getCorrelationId(req);
  const url = req.url ?? '/';
  const m = url.match(/^\/api\/v1\/auth\/account\/([^\/]+)/);
  const requestedUserId = m ? m[1] : '';
  if (!requestedUserId) { errorJson(res, 400, 'INVALID_REQUEST', 'userId required', correlationId); return; }

  // SECURITY: Verify JWT and enforce ownership - extract userId from validated token
  const authToken = extractBearerToken(req);
  if (!authToken) { errorJson(res, 401, 'UNAUTHORIZED', 'authorization header required', correlationId); return; }
  const vr = verifyJwt(authToken);
  if (!vr.valid || !vr.payload?.sub) { errorJson(res, 401, 'UNAUTHORIZED', vr.error ?? 'invalid token', correlationId); return; }
  const authenticatedUserId = vr.payload.sub;

  // SECURITY: IDOR protection - reject cross-user access
  if (authenticatedUserId !== requestedUserId) {
    logSecurityEvent('account_access_denied', { userId: authenticatedUserId, ip: clientIp(req), correlationId, detail: { requestedUserId, authenticatedUserId } });
    errorJson(res, 403, 'FORBIDDEN', 'access denied: cannot view another user\'s account', correlationId);
    return;
  }

  const credential = await getCredentialByUserId(requestedUserId);
  if (!credential) { errorJson(res, 404, 'NOT_FOUND', 'account not found', correlationId); return; }
  const tenantId = await getUserTenantId(requestedUserId);
  json(res, 200, {
    user: {
      id: credential.userId,
      username: credential.username,
      role: credential.role,
      status: credential.status,
      emailVerified: credential.emailVerified,
      createdAt: credential.createdAt,
      tenantId,
    },
  }, correlationId);
}

// ---------------------------------------------------------------- Route table
const AUTH_ROUTES: Record<string, (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>> = {
  'GET /api/v1/auth/health': handleHealth,
  'POST /api/v1/auth/register': handleRegister,
  'POST /api/v1/auth/login': handleLogin,
  'POST /api/v1/auth/logout': handleLogout,
  'POST /api/v1/auth/refresh': handleRefresh,
  'GET /api/v1/auth/jwks': handleJwks,
  'POST /api/v1/auth/introspect': handleIntrospect,
  'POST /api/v1/auth/forgot-password': handleForgotPassword,
  'POST /api/v1/auth/reset-password': handleResetPassword,
  'GET /api/v1/auth/verify-email': handleVerifyEmail,
  'GET /api/v1/auth/account/*': handleAccountStatus,
};

const server = http.createServer(async (req: http.IncomingMessage, res: http.ServerResponse) => {
  const url = req.url ?? '/';
  const pathname = url.split('?')[0];
  const method = req.method ?? 'GET';

  // Health contract: full {status, service, version, timestamp} — public, no auth.
  if (pathname === '/health' || pathname === '/healthz') {
    await handleHealth(req, res);
    return;
  }

  const handler = AUTH_ROUTES[`${method} ${pathname}`];
  if (handler) {
    await handler(req, res);
    return;
  }

  // Wildcard match for /api/v1/auth/account/<userId>
  if (method === 'GET' && pathname.startsWith('/api/v1/auth/account/')) {
    await handleAccountStatus(req, res);
    return;
  }

  json(res, 404, { error: { code: 'NOT_FOUND', message: 'not found', correlationId: getCorrelationId(req) } }, getCorrelationId(req));
});

// Initialize PostgreSQL pool on startup
initPgPool().then((ok) => {
  if (ok) {
    console.log('[auth-service] PostgreSQL pool initialized for tenant lookup');
    // Load persisted refresh tokens for cross-restart persistence
    loadRefreshTokens();
  } else {
    console.warn('[auth-service] PostgreSQL not available — tenantId will be undefined in tokens (dev mode)');
  }
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('[auth-service] SIGTERM received, closing PostgreSQL pool...');
  await closePgPool();
  server.close(() => process.exit(0));
});
process.on('SIGINT', async () => {
  console.log('[auth-service] SIGINT received, closing PostgreSQL pool...');
  await closePgPool();
  server.close(() => process.exit(0));
});

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`${SERVICE} listening on ${PORT}`);
});

export { server };