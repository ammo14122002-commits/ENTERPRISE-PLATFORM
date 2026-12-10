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

// ---------------------------------------------------------------- PostgreSQL connection (for tenant lookup)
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
  | 'NOT_READY';            // Service not ready (DB not verified)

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

let pgPool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; end: () => Promise<void> } | null = null;
let pgReady = false; // Readiness gate: true only after successful connectivity verification

async function initPgPool(): Promise<boolean> {
  let pg: { Pool: new (config: { connectionString: string; }) => { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; end: () => Promise<void> } };
  try {
    pg = require('pg') as { Pool: new (config: { connectionString: string; }) => { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; end: () => Promise<void> } };
  } catch {
    pgReady = false;
    return false;
  }
  const config = defaultDbConfig();
  const connectionString = buildConnectionString(config);
  const pool = new pg.Pool({ connectionString });

  // Verify actual connectivity with a real query before marking ready
  try {
    await pool.query('SELECT 1');
    // Verify required tables exist (users, tenants)
    const { rows: tableCheck } = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('users', 'tenants')
    `);
    if (tableCheck.length < 2) {
      throw new Error('Required tables (users, tenants) not found');
    }
    pgPool = pool;
    pgReady = true;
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
    const { rows } = await pgPool.query(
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

function getCredentialByUsername(username: string): Credential | undefined {
  return credentials.get(username.toLowerCase());
}

function getCredentialByUserId(userId: string): Credential | undefined {
  const username = byUserId.get(userId);
  return username ? credentials.get(username) : undefined;
}

function createCredential(username: string, password: string, role: string, email?: string): Credential {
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
  credentials.set(credential.username, credential);
  byUserId.set(userId, credential.username);
  return credential;
}

function setPasswordHash(credential: Credential, password: string): void {
  const { salt, hash } = hashPassword(password);
  credential.salt = salt;
  credential.passwordHash = hash;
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
  const credential = getCredentialByUsername(username);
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
    return { ok: false, error: 'invalid credentials', userId: credential.userId };
  }

  // Successful auth: reset failure tracking.
  credential.failedAttempts = 0;
  credential.lockedUntil = 0;
  if (credential.status !== 'active') credential.status = 'active';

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
  return { token, familyId: fid, entry };
}

function revokeToken(token: string): void {
  const entry = refreshTokens.get(token);
  if (entry) entry.revoked = true;
}

function revokeFamily(familyId: string): void {
  for (const entry of refreshTokens.values()) {
    if (entry.familyId === familyId) entry.revoked = true;
  }
}

function revokeAllForUser(userId: string): void {
  for (const entry of refreshTokens.values()) {
    if (entry.userId === userId) entry.revoked = true;
  }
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
  if (!username || !password) { errorJson(res, 400, 'INVALID_REQUEST', 'username and password required', correlationId); return; }
  if (getCredentialByUsername(username)) { errorJson(res, 409, 'CONFLICT', 'username already exists', correlationId); return; }
  if (password.length < 8) { errorJson(res, 400, 'INVALID_REQUEST', 'password must be at least 8 characters', correlationId); return; }

  const credential = createCredential(username, password, role, email);
  const verifyToken = makeOneTimeToken(verifyTokens, credential.userId, JWT_VERIFY_TTL_SECONDS);
  // Provider-neutral: verification email would be sent here. Token is logged for dev retrieval.
  logSecurityEvent('account_registered', { userId: credential.userId, username: credential.username, ip, correlationId, detail: { role, emailVerified: false } });
  json(res, 201, {
    user: { id: credential.userId, username: credential.username, role: credential.role, status: credential.status, emailVerified: credential.emailVerified },
    verifyToken, // dev-only: in production this is delivered out-of-band via email
    message: 'registration complete; verify email to activate account',
  }, correlationId);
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

  const entry = refreshTokens.get(refreshToken);
  if (!entry) {
    logSecurityEvent('refresh_unknown_token', { ip, correlationId });
    errorJson(res, 401, 'UNAUTHORIZED', 'invalid refresh token', correlationId);
    return;
  }
  if (entry.revoked) {
    // Reuse of a revoked token => revoke the entire family (token theft / reuse detection).
    revokeFamily(entry.familyId);
    logSecurityEvent('refresh_revoked_token_reuse', { userId: entry.userId, ip, correlationId, detail: { familyId: entry.familyId } });
    errorJson(res, 401, 'REFRESH_REVOKED', 'refresh token revoked; family revoked', correlationId);
    return;
  }
  if (entry.used) {
    // Reuse of an already-used (rotated) token => revoke the entire family.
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

  const credential = getCredentialByUserId(entry.userId);
  if (!credential || credential.status === 'disabled' || credential.status === 'locked') {
    revokeFamily(entry.familyId);
    logSecurityEvent('refresh_account_ineligible', { userId: entry.userId, ip, correlationId, detail: { status: credential?.status } });
    errorJson(res, 401, 'UNAUTHORIZED', 'account not eligible for refresh', correlationId);
    return;
  }

  // Look up current tenantId from authoritative database (never trust in-memory or incoming token)
  // CRITICAL: Validate tenant BEFORE marking token as used (atomicity requirement)
  let tenantId: string;
  try {
    tenantId = await getUserTenantId(entry.userId);
  } catch (err) {
    if (err instanceof TenantLookupError) {
      logSecurityEvent('refresh_tenant_lookup_failed', { userId: entry.userId, ip, correlationId, detail: { code: err.code, message: err.message } });
      // Fail closed: do NOT mark token as used, do NOT issue new tokens
      // Map error codes to appropriate HTTP responses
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
      };
      const mapped = errorMap[err.code] || { status: 500, code: 'INTERNAL_ERROR', message: 'internal authentication failure' };
      errorJson(res, mapped.status, mapped.code, mapped.message, correlationId);
      return;
    }
    // Unexpected error - fail closed
    logSecurityEvent('refresh_tenant_lookup_unexpected_error', { userId: entry.userId, ip, correlationId, detail: { error: String(err) } });
    errorJson(res, 500, 'INTERNAL_ERROR', 'internal authentication failure', correlationId);
    return;
  }

  // Tenant validation succeeded - NOW mark token as used (atomicity: validate first, then consume)
  entry.used = true;

  const { token: newRefreshToken } = makeRefreshToken(entry.userId, entry.familyId);
  const accessToken = signJwt({ sub: entry.userId, role: credential.role, tenantId });
  logSecurityEvent('refresh_rotated', { userId: entry.userId, ip, correlationId, detail: { familyId: entry.familyId, tenantId } });
  json(res, 200, {
    access_token: accessToken,
    refresh_token: newRefreshToken,
    token_type: 'Bearer',
    expires_in: JWT_TTL_SECONDS,
  }, correlationId);
}

// GET /api/v1/auth/jwks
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
  const credential = getCredentialByUsername(username);
  if (credential && credential.status !== 'disabled') {
    const resetToken = makeOneTimeToken(resetTokens, credential.userId, JWT_RESET_TTL_SECONDS);
    // Provider-neutral: reset email would be sent here; token logged for dev retrieval.
    logSecurityEvent('password_reset_requested', { userId: credential.userId, username, ip, correlationId });
  } else {
    logSecurityEvent('password_reset_requested_unknown_user', { username, ip, correlationId });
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

  const credential = getCredentialByUserId(entry.userId);
  if (!credential) { errorJson(res, 400, 'INVALID_TOKEN', 'reset token user not found', correlationId); return; }
  setPasswordHash(credential, newPassword);
  credential.emailVerified = true;
  credential.status = 'active';
  credential.failedAttempts = 0;
  credential.lockedUntil = 0;
  revokeAllForUser(entry.userId); // invalidate all sessions on password change
  logSecurityEvent('password_reset_completed', { userId: entry.userId, username: credential.username, ip, correlationId });
  json(res, 200, { message: 'password reset complete; all sessions revoked' }, correlationId);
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

  const credential = getCredentialByUserId(entry.userId);
  if (!credential) { errorJson(res, 400, 'INVALID_TOKEN', 'verification token user not found', correlationId); return; }
  credential.emailVerified = true;
  credential.status = 'active';
  logSecurityEvent('email_verified', { userId: entry.userId, username: credential.username, ip, correlationId });
  json(res, 200, { message: 'email verified; account activated' }, correlationId);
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

  const credential = getCredentialByUserId(requestedUserId);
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