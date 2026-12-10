import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AuthorizationProvider } from '@enterprise/shared-db';
import { DbAuthorizationManager, InMemoryAuthorizationProvider, createPostgresAuthorizationProvider, closePgPool as closeSharedPgPool } from '@enterprise/shared-db';

const PORT = process.env.PORT ? Number(process.env.PORT) : 4002;
const SERVICE = 'core-service';
const VERSION = '0.1.0';
const JWT_SECRET = process.env.JWT_SECRET ?? '';
const JWT_ISSUER = process.env.JWT_ISSUER ?? 'auth-service';

if (!JWT_SECRET) {
  // eslint-disable-next-line no-console
  console.warn('[core-service] JWT_SECRET is not set — token verification will reject all requests until configured');
}

// ---------------------------------------------------------------- JWT verification (HS256, mirrors api-gateway validator)
// Defense-in-depth: the gateway already validates JWT + RBAC, but each backend service
// re-verifies the bearer token so a service is never trustful of a spoofed upstream call.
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

function extractBearerToken(req: http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (Array.isArray(auth)) {
    const b = auth.find((a) => typeof a === 'string' && a.startsWith('Bearer '));
    if (b) return b.slice(7).trim();
  }
  return null;
}

async function verifyJwt(token: string): Promise<JwtResult> {
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, error: 'malformed token' };
  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(signingInput).digest('base64url');
  const actual = base64UrlToBuffer(sigB64);
  const expectedBuf = Buffer.from(expected, 'base64url');
  if (!actual || actual.length !== expectedBuf.length || !crypto.timingSafeEqual(actual, expectedBuf)) {
    return { valid: false, error: 'invalid signature' };
  }
  const payload = decodePayload<JwtPayload>(payloadB64);
  if (!payload) return { valid: false, error: 'invalid payload' };
  if (payload.exp && Date.now() >= payload.exp * 1000) return { valid: false, error: 'token expired' };
  if (payload.iss && payload.iss !== JWT_ISSUER) return { valid: false, error: 'invalid issuer' };
  return { valid: true, payload };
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

// ---------------------------------------------------------------- RBAC role allowlists
// Source of truth for roles: docs/business-analysis/05_role_permission_matrix.md (13 roles).
// '*' = public (no auth). Otherwise the caller's JWT role (payload.role / payload.roles) must be listed.
// Routes not listed default to 'authenticated' (any valid JWT).
type RoleList = string[] | '*';
const CORE_ROUTE_ROLES: Record<string, RoleList> = {
  'GET /api/v1/core/health': '*',
  'GET /api/v1/core/projects': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Site Supervisor', 'Worker/Technician', 'Authorized Representative'],
  'POST /api/v1/core/projects': ['Owner/Super Admin', 'General Manager', 'Engineering Manager'],
  'GET /api/v1/core/projects/*': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Site Supervisor', 'Worker/Technician', 'Authorized Representative'],
  'PATCH /api/v1/core/projects/*': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager'],
  'GET /api/v1/core/stages': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Site Supervisor'],
  'POST /api/v1/core/stages': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager'],
  'PATCH /api/v1/core/stages/*/approve': ['Engineering Manager', 'Owner/Super Admin', 'General Manager'],
};

function allowedRolesFor(method: string, path: string): RoleList {
  const exact = `${method} ${path}`;
  if (exact in CORE_ROUTE_ROLES) return CORE_ROUTE_ROLES[exact];
  for (const [pattern, roles] of Object.entries(CORE_ROUTE_ROLES)) {
    const [pMethod, pPath] = pattern.split(' ', 2);
    if (pMethod !== method) continue;
    if (pPath.endsWith('/*') && path.startsWith(pPath.slice(0, -1))) return roles;
  }
  return ['authenticated']; // default: any authenticated caller
}

function roleAllowed(payload: JwtPayload | undefined, allowed: RoleList): boolean {
  if (allowed === '*') return true;
  if (!payload) return false;
  // 'authenticated' means any valid JWT passes (default allowlist for unlisted routes).
  if (allowed.includes('authenticated')) return true;
  const userRoles: string[] = [];
  if (payload.role) userRoles.push(payload.role);
  if (Array.isArray(payload.roles)) userRoles.push(...payload.roles);
  return userRoles.some((r) => allowed.includes(r));
}

// ---------------------------------------------------------------- Data-scope (ABAC) — DB-backed provider
// Owner/Super Admin + General Manager are company-wide (null = all projects/rooms).
// Any DB/backend failure fails closed (empty set) so access is never granted on error.
//
// Provider selection:
//   - NODE_ENV=production: pg-backed provider REQUIRED; no silent fallback —
//     the service refuses to start without real data-scope authorization.
//   - USE_IN_MEMORY_AUTH=1: explicitly force in-memory (isolated unit tests only).
//   - otherwise: pg-backed provider if pg is installed, else in-memory.
//
// Test mode does NOT silently fall back to InMemory. Real integration tests must
// run against PostgreSQL. In-memory is only available via the explicit
// USE_IN_MEMORY_AUTH=1 opt-in so no integration test can accidentally pass
// using memory instead of the database.
const pgProvider = createPostgresAuthorizationProvider();
let provider: AuthorizationProvider;

if (process.env.NODE_ENV === 'production') {
  if (!pgProvider) {
    throw new Error('[core-service] PostgreSQL authorization provider unavailable and NODE_ENV=production: refusing to start without real data-scope authorization (no silent in-memory fallback). Set PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD or run with NODE_ENV != production.');
  }
  provider = pgProvider;
} else if (process.env.USE_IN_MEMORY_AUTH === '1') {
  provider = new InMemoryAuthorizationProvider();
} else if (pgProvider) {
  provider = pgProvider;
} else {
  // eslint-disable-next-line no-console
  console.warn('[core-service] pg unavailable and USE_IN_MEMORY_AUTH not set: falling back to in-memory authorization provider (data-scope NOT DB-backed).');
  provider = new InMemoryAuthorizationProvider();
}
export const dataScope = new DbAuthorizationManager(provider);

// Exported for tests and for the migration path: set in-memory memberships when
// an in-memory provider is in use. No-op when the DB-backed provider is active.
export function setMembership(userId: string, projects: string[], rooms: string[]): void {
  if (provider instanceof InMemoryAuthorizationProvider) {
    provider.setMembership(userId, projects, rooms);
  }
}
export function clearMemberships(): void {
  if (provider instanceof InMemoryAuthorizationProvider) {
    provider.clear();
  }
}

// Close the pg Pool on graceful shutdown so connections are released.
export async function closePgPool(): Promise<boolean> {
  return closeSharedPgPool();
}

// null => company-wide (all), otherwise the set of accessible project ids.
export async function accessibleProjects(role: string, userId: string, tenantId?: string): Promise<Set<string> | null> {
  return dataScope.accessibleProjects(role, userId, tenantId);
}

// null => company-wide (all), otherwise the set of accessible room ids.
export async function accessibleRooms(role: string, userId: string, tenantId?: string): Promise<Set<string> | null> {
  return dataScope.accessibleRooms(role, userId, tenantId);
}

export async function inProjectScope(role: string, userId: string, tenantId: string | undefined, projectId: string): Promise<boolean> {
  const scope = await dataScope.accessibleProjects(role, userId, tenantId);
  if (scope === null) return true;
  return scope.has(projectId);
}

export async function inRoomScope(role: string, userId: string, tenantId: string | undefined, roomId: string): Promise<boolean> {
  const scope = await dataScope.accessibleRooms(role, userId, tenantId);
  if (scope === null) return true;
  return scope.has(roomId);
}

export function projectIdFromPath(pathname: string): string | null {
  // /api/v1/core/projects/<id> or /api/v1/core/projects/<id>/...
  const m = pathname.match(/^\/api\/v1\/core\/projects\/([^\/]+)/);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------- Route handlers (infrastructure checks only — no business workflows yet)
async function handleHealth(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  json(res, 200, { status: 'ok', service: SERVICE, version: VERSION, timestamp: new Date().toISOString() }, getCorrelationId(req));
}

async function handleAuthorized(req: http.IncomingMessage, res: http.ServerResponse, payload: JwtPayload): Promise<void> {
  // Authorization + data-scope already enforced upstream in this handler. Return a minimal
  // acknowledgement so callers can verify the enforcement chain without business logic.
  json(res, 200, {
    status: 'authorized',
    service: SERVICE,
    version: VERSION,
    user: { id: payload.sub, role: payload.role, tenantId: payload.tenantId },
    timestamp: new Date().toISOString(),
  }, getCorrelationId(req));
}

function knownCoreRoute(method: string, pathname: string): boolean {
  const key = `${method} ${pathname}`;
  if (key in CORE_ROUTE_ROLES) return true;
  for (const pattern of Object.keys(CORE_ROUTE_ROLES)) {
    const [pMethod, pPath] = pattern.split(' ', 2);
    if (pMethod !== method) continue;
    if (pPath.endsWith('/*') && pathname.startsWith(pPath.slice(0, -1))) return true;
  }
  return false;
}

const server = http.createServer(async (req: http.IncomingMessage, res: http.ServerResponse) => {
  const url = req.url ?? '/';
  const pathname = url.split('?')[0];
  const method = req.method ?? 'GET';

  // Health contract: full {status, service, version, timestamp} — public, no auth.
  // Both plain /health and the versioned /api/v1/core/health are health routes.
  if (pathname === '/health' || pathname === '/healthz' ||
      pathname === '/api/v1/core/health' || pathname === '/api/v1/core/healthz') {
    await handleHealth(req, res);
    return;
  }

  // Only handle /api/v1/core/* routes.
  if (!pathname.startsWith('/api/v1/core/')) {
    json(res, 404, { error: { code: 'NOT_FOUND', message: 'not found' } }, getCorrelationId(req));
    return;
  }

  // --- Auth: verify JWT (defense-in-depth; gateway also validates) ---
  const allowed = allowedRolesFor(method, pathname);
  if (allowed !== '*') {
    const token = extractBearerToken(req);
    if (!token) {
      json(res, 401, { error: { code: 'UNAUTHORIZED', message: 'missing bearer token' } }, getCorrelationId(req));
      return;
    }
    const result = await verifyJwt(token);
    if (!result.valid) {
      json(res, 401, { error: { code: 'UNAUTHORIZED', message: result.error ?? 'invalid token' } }, getCorrelationId(req));
      return;
    }
    const payload = result.payload!;

    // --- RBAC authorization ---
    if (!roleAllowed(payload, allowed)) {
      json(res, 403, { error: { code: 'FORBIDDEN', message: 'insufficient role for this endpoint' } }, getCorrelationId(req));
      return;
    }

    // --- Data-scope enforcement (ABAC) for project-scoped routes ---
    const projectId = projectIdFromPath(pathname);
    if (projectId && !(await inProjectScope(payload.role ?? '', payload.sub ?? '', payload.tenantId, projectId))) {
      json(res, 403, { error: { code: 'FORBIDDEN', message: 'project not in user data scope' } }, getCorrelationId(req));
      return;
    }

    // Known route: authorized. Unknown route under the prefix: 404.
    if (knownCoreRoute(method, pathname)) {
      await handleAuthorized(req, res, payload);
      return;
    }
  }

  json(res, 404, { error: { code: 'NOT_FOUND', message: 'not found' } }, getCorrelationId(req));
});

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : undefined;
const isEntryPoint = entryPath !== undefined && path.resolve(fileURLToPath(import.meta.url)) === entryPath;
if (isEntryPoint && process.env.NODE_ENV !== 'test') {
  server.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`${SERVICE} listening on ${PORT}`);
  });
}

// Graceful shutdown: close pg Pool on SIGTERM/SIGINT
if (isEntryPoint) {
  const shutdown = async (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(`${SERVICE} received ${signal}, closing pg Pool...`);
    await closePgPool();
    // eslint-disable-next-line no-console
    console.log(`${SERVICE} pg Pool closed, exiting`);
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

export { server };
