import http from 'node:http';
import crypto from 'node:crypto';

/*============================================================================
  ENTERPRISE-PLATFORM — API GATEWAY (Phase 1)
  Single entry point for all three frontends over the shared backend.
  Responsibilities: routing, auth validation (JWT), authorization (RBAC),
  rate limiting, API versioning (/api/v1/), observability, health checks.
============================================================================*/

const PORT = process.env.PORT ? Number(process.env.PORT) : 3001;
const SERVICE = 'api-gateway';
const VERSION = '0.1.0';

// ---------------------------------------------------------------- CORS
const CORS_ORIGINS = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const ALLOW_ALL_ORIGINS = CORS_ORIGINS.length === 0;

// ---------------------------------------------------------------- JWT (provider-neutral adapter)
// Algorithm: HS256 (shared secret, JWT_SECRET) or RS256 (public key, JWT_PUBLIC_KEY).
// Dev-only bypass: JWT_DEV_BYPASS=true accepts any well-formed JWT without
// signature verification — never enabled in production, clearly a placeholder
// pending CF-02/CF-11 provider decisions and auth-service JWKS publication.
const JWT_ALGORITHM = (process.env.JWT_ALGORITHM ?? 'HS256').toUpperCase();
const JWT_SECRET = process.env.JWT_SECRET ?? '';
const JWT_PUBLIC_KEY = process.env.JWT_PUBLIC_KEY ?? '';
const JWT_DEV_BYPASS = process.env.JWT_DEV_BYPASS === 'true';
const JWT_ISSUER = process.env.JWT_ISSUER ?? 'auth-service';
const NODE_ENV = process.env.NODE_ENV ?? 'development';

// Production startup guard: fail closed if JWT_DEV_BYPASS is enabled in production
if (NODE_ENV === 'production' && JWT_DEV_BYPASS) {
  console.error('[FATAL] JWT_DEV_BYPASS cannot be enabled in production (NODE_ENV=production). Exiting.');
  process.exit(1);
}

interface JwtPayload {
  sub?: string;
  role?: string;
  roles?: string[];
  exp?: number;
  iat?: number;
  iss?: string;
  [key: string]: unknown;
}

interface JwtResult {
  valid: boolean;
  payload?: JwtPayload;
  error?: string;
}

abstract class JwtValidator {
  abstract validate(token: string): Promise<JwtResult>;
}

// HS256 validator — HMAC SHA-256 with shared secret.
class Hs256JwtValidator extends JwtValidator {
  constructor(private secret: string) { super(); }
  async validate(token: string): Promise<JwtResult> {
    const parts = token.split('.');
    if (parts.length !== 3) return { valid: false, error: 'malformed token' };
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const expected = crypto.createHmac('sha256', this.secret).update(signingInput).digest('base64url');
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
}

// RS256 validator — RSASSA-PKCS1-v1_5 with SHA-256 and a PEM public key.
class Rs256JwtValidator extends JwtValidator {
  constructor(private publicKey: string) { super(); }
  async validate(token: string): Promise<JwtResult> {
    const parts = token.split('.');
    if (parts.length !== 3) return { valid: false, error: 'malformed token' };
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signingInput);
    verifier.end();
    const sig = base64UrlToBuffer(sigB64);
    if (!sig) return { valid: false, error: 'invalid signature encoding' };
    let valid = false;
    try { valid = verifier.verify(this.publicKey, sig); } catch { valid = false; }
    if (!valid) return { valid: false, error: 'invalid signature' };
    const payload = decodePayload<JwtPayload>(payloadB64);
    if (!payload) return { valid: false, error: 'invalid payload' };
    if (payload.exp && Date.now() >= payload.exp * 1000) return { valid: false, error: 'token expired' };
    if (payload.iss && payload.iss !== JWT_ISSUER) return { valid: false, error: 'invalid issuer' };
    return { valid: true, payload };
  }
}

// Dev-only bypass — accepts any syntactically valid JWT without verifying.
// SECURITY: must never be true in production. Explicitly gated by env flag.
class DevBypassJwtValidator extends JwtValidator {
  async validate(token: string): Promise<JwtResult> {
    const parts = token.split('.');
    if (parts.length !== 3) return { valid: false, error: 'malformed token' };
    const payload = decodePayload<JwtPayload>(parts[1]);
    if (!payload) return { valid: false, error: 'invalid payload' };
    if (payload.exp && Date.now() >= payload.exp * 1000) return { valid: false, error: 'token expired' };
    return { valid: true, payload, error: 'dev bypass: signature not verified' };
  }
}

function decodePayload<T>(b64url: string): T | null {
  try {
    const json = Buffer.from(b64url, 'base64url').toString('utf8');
    return JSON.parse(json) as T;
  } catch { return null; }
}

function base64UrlToBuffer(input: string): Buffer | null {
  try {
    // Node base64url tolerates missing padding.
    return Buffer.from(input, 'base64url');
  } catch { return null; }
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

function buildJwtValidator(): JwtValidator {
  if (JWT_DEV_BYPASS) {
    // eslint-disable-next-line no-console
    console.warn('[api-gateway] JWT_DEV_BYPASS=true — signature verification DISABLED (dev only)');
    return new DevBypassJwtValidator();
  }
  if (JWT_ALGORITHM === 'RS256') {
    if (!JWT_PUBLIC_KEY) throw new Error('JWT_ALGORITHM=RS256 but JWT_PUBLIC_KEY is not set');
    return new Rs256JwtValidator(JWT_PUBLIC_KEY);
  }
  if (!JWT_SECRET) throw new Error('JWT_SECRET is required for HS256 validation');
  return new Hs256JwtValidator(JWT_SECRET);
}

let jwtValidator: JwtValidator;
try {
  jwtValidator = buildJwtValidator();
} catch (e) {
  // Defer the error to request time so the server can still boot for health checks.
  jwtValidator = { validate: async () => ({ valid: false, error: `jwt validator misconfigured: ${e instanceof Error ? e.message : String(e)}` }) };
}

// ---------------------------------------------------------------- Rate limiting (fixed window, per IP)
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX ?? 100);
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60000);

interface RateLimitWindow { count: number; resetAt: number; }
const rateLimitStore = new Map<string, RateLimitWindow>();

function rateLimitCheck(ip: string): { allowed: boolean; remaining: number; resetAt: number; retryAfter?: number } {
  const now = Date.now();
  let window = rateLimitStore.get(ip);
  if (!window || now >= window.resetAt) {
    window = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateLimitStore.set(ip, window);
  }
  window.count += 1;
  const remaining = Math.max(0, RATE_LIMIT_MAX - window.count);
  const allowed = window.count <= RATE_LIMIT_MAX;
  if (!allowed) {
    return { allowed, remaining: 0, resetAt: window.resetAt, retryAfter: Math.ceil((window.resetAt - now) / 1000) };
  }
  return { allowed, remaining, resetAt: window.resetAt };
}

// Prune stale windows periodically.
setInterval(() => {
  const now = Date.now();
  for (const [ip, w] of rateLimitStore.entries()) {
    if (now >= w.resetAt) rateLimitStore.delete(ip);
  }
}, 60000).unref?.();

// ---------------------------------------------------------------- RBAC role table
// Role allowlists per route pattern. '*' = public (no auth). Otherwise the
// caller's JWT role (payload.role / payload.roles) must be listed.
// Routes not listed default to 'authenticated' (any valid JWT).
// Source of truth for roles: docs/business-analysis/05_role_permission_matrix.md (13 roles).
type RoleList = string[] | '*';
const ROUTE_ROLES: Record<string, RoleList> = {
  // Auth — public login/token endpoints.
  'GET /api/v1/auth/health': '*',
  'POST /api/v1/auth/login': '*',
  'POST /api/v1/auth/token': '*',
  'POST /api/v1/auth/refresh': '*',

  // Core — projects, rooms, stages, quotes, contracts, purchases, finance.
  'GET /api/v1/core/projects': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Site Supervisor', 'Worker/Technician', 'Authorized Representative'],
  'POST /api/v1/core/projects': ['Owner/Super Admin', 'General Manager', 'Engineering Manager'],
  'GET /api/v1/core/projects/*': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Site Supervisor', 'Worker/Technician', 'Authorized Representative'],
  'PATCH /api/v1/core/projects/*': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager'],
  'GET /api/v1/core/stages': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Site Supervisor'],
  'POST /api/v1/core/stages': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager'],
  'PATCH /api/v1/core/stages/*/approve': ['Engineering Manager', 'Owner/Super Admin', 'General Manager'],

  // Document — files, signed URLs, metadata.
  'GET /api/v1/document/files': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Procurement/Authorized Buyer', 'Site Supervisor'],
  'POST /api/v1/document/files': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Procurement/Authorized Buyer', 'Site Supervisor'],
  'GET /api/v1/document/files/*/url': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Procurement/Authorized Buyer', 'Site Supervisor', 'Worker/Technician', 'Authorized Representative'],

  // Notification — preferences, templates.
  'GET /api/v1/notification/preferences': ['Owner/Super Admin', 'General Manager', 'Customer', 'Engineering Manager', 'Site Supervisor', 'Worker/Technician'],
  'PATCH /api/v1/notification/preferences': ['Owner/Super Admin', 'General Manager', 'Customer', 'Engineering Manager', 'Site Supervisor', 'Worker/Technician'],
};

function allowedRolesFor(method: string, path: string): RoleList {
  const exact = `${method} ${path}`;
  if (exact in ROUTE_ROLES) return ROUTE_ROLES[exact];
  // wildcard match for '/.../*' patterns
  for (const [pattern, roles] of Object.entries(ROUTE_ROLES)) {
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

// ---------------------------------------------------------------- Service routing
const SERVICE_TARGETS: Record<string, string> = {
  auth: process.env.AUTH_SERVICE_URL ?? 'http://localhost:4001',
  core: process.env.CORE_SERVICE_URL ?? 'http://localhost:4002',
  document: process.env.DOCUMENT_SERVICE_URL ?? 'http://localhost:4004',
  notification: process.env.NOTIFICATION_SERVICE_URL ?? 'http://localhost:4005',
};

function routeService(fullPath: string): { service: string; target: string; upstreamPath: string } | null {
  const pathname = fullPath.split('?')[0];
  const m = pathname.match(/^\/api\/v1\/(auth|core|document|notification)(\/.*)?$/);
  if (!m) return null;
  const service = m[1];
  // Forward the FULL upstream path (e.g. /api/v1/auth/login) so upstream services
  // see the same path they register (they mount routes like /api/v1/auth/login).
  const upstreamPath = pathname || '/';
  const target = SERVICE_TARGETS[service];
  if (!target) return null;
  return { service, target, upstreamPath };
}

// ---------------------------------------------------------------- OpenAPI specs (per service)
type OpenAPI = Record<string, unknown>;

const OPENAPI_AUTH: OpenAPI = {
  openapi: '3.0.3',
  info: { title: 'Auth Service', version: '0.1.0', description: 'Identity, sessions, RBAC' },
  servers: [{ url: 'http://localhost:4001/api/v1' }],
  paths: {
    '/auth/health': { get: { summary: 'Health', responses: { '200': { description: 'OK' } } } },
    '/auth/login': { post: { summary: 'Login', responses: { '200': { description: 'Token issued' } } } },
    '/auth/token': { post: { summary: 'Issue token', responses: { '200': { description: 'Token' } } } },
    '/auth/refresh': { post: { summary: 'Refresh token', responses: { '200': { description: 'Refreshed' } } } },
  },
};
const OPENAPI_CORE: OpenAPI = {
  openapi: '3.0.3',
  info: { title: 'Core Service', version: '0.1.0', description: 'Projects, rooms, stages, quotes, contracts, purchases, finance' },
  servers: [{ url: 'http://localhost:4002/api/v1' }],
  paths: {
    '/core/health': { get: { summary: 'Health', responses: { '200': { description: 'OK' } } } },
    '/core/projects': {
      get: { summary: 'List projects', responses: { '200': { description: 'Projects' } } },
      post: { summary: 'Create project', responses: { '201': { description: 'Created' } } },
    },
    '/core/projects/{id}': {
      get: { summary: 'Get project', responses: { '200': { description: 'Project' } } },
      patch: { summary: 'Update project', responses: { '200': { description: 'Updated' } } },
    },
    '/core/stages': {
      get: { summary: 'List stages', responses: { '200': { description: 'Stages' } } },
      post: { summary: 'Create stage', responses: { '201': { description: 'Created' } } },
    },
    '/core/stages/{id}/approve': { patch: { summary: 'Approve stage', responses: { '200': { description: 'Approved' } } } },
  },
};
const OPENAPI_DOCUMENT: OpenAPI = {
  openapi: '3.0.3',
  info: { title: 'Document Service', version: '0.1.0', description: 'Files, signed URLs, metadata' },
  servers: [{ url: 'http://localhost:4004/api/v1' }],
  paths: {
    '/document/health': { get: { summary: 'Health', responses: { '200': { description: 'OK' } } } },
    '/document/files': {
      get: { summary: 'List files', responses: { '200': { description: 'Files' } } },
      post: { summary: 'Upload file', responses: { '201': { description: 'Uploaded' } } },
    },
    '/document/files/{id}/url': { get: { summary: 'Get signed URL', responses: { '200': { description: 'Signed URL' } } } },
  },
};
const OPENAPI_NOTIFICATION: OpenAPI = {
  openapi: '3.0.3',
  info: { title: 'Notification Service', version: '0.1.0', description: 'Email, SMS, push' },
  servers: [{ url: 'http://localhost:4005/api/v1' }],
  paths: {
    '/notification/health': { get: { summary: 'Health', responses: { '200': { description: 'OK' } } } },
    '/notification/preferences': {
      get: { summary: 'Get preferences', responses: { '200': { description: 'Preferences' } } },
      patch: { summary: 'Update preferences', responses: { '200': { description: 'Updated' } } },
    },
  },
};

const OPENAPI_SPECS: Record<string, OpenAPI> = {
  auth: OPENAPI_AUTH,
  core: OPENAPI_CORE,
  document: OPENAPI_DOCUMENT,
  notification: OPENAPI_NOTIFICATION,
};

const OPENAPI_AGGREGATE: OpenAPI = {
  openapi: '3.0.3',
  info: { title: 'Enterprise Platform API Gateway', version: VERSION, description: 'Aggregated OpenAPI contracts for all services' },
  servers: [{ url: `http://localhost:${PORT}/api/v1` }],
  paths: {},
  components: {
    schemas: {},
    securitySchemes: {
      BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
  },
  tags: [
    { name: 'auth', description: 'Authentication' },
    { name: 'core', description: 'Core business domain' },
    { name: 'document', description: 'Documents and media' },
    { name: 'notification', description: 'Notifications' },
  ],
  externalDocs: {
    description: 'Per-service contracts',
    url: '/api/openapi',
  },
};

// ---------------------------------------------------------------- Logging & headers
function log(level: string, message: string, fields: Record<string, unknown> = {}): void {
  const entry = { level, message, service: SERVICE, timestamp: new Date().toISOString(), ...fields };
  process.stdout.write(JSON.stringify(entry) + '\n');
}

function setSecurityHeaders(res: http.ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
}

function getCorrelationId(req: http.IncomingMessage): string {
  const h = req.headers['x-correlation-id'];
  if (typeof h === 'string' && h.trim() !== '') return h.trim();
  if (Array.isArray(h) && h.length > 0 && h[0].trim() !== '') return h[0].trim();
  return crypto.randomUUID();
}

function json(res: http.ServerResponse, status: number, body: unknown, correlationId: string): void {
  res.setHeader('X-Correlation-Id', correlationId);
  res.setHeader('Content-Type', 'application/json');
  res.writeHead(status);
  res.end(JSON.stringify(body));
}

function errorEnvelope(res: http.ServerResponse, status: number, code: string, message: string, correlationId: string, headers?: Record<string, string>): void {
  res.setHeader('X-Correlation-Id', correlationId);
  res.setHeader('Content-Type', 'application/json');
  if (headers) for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.writeHead(status);
  res.end(JSON.stringify({ error: { code, message, correlationId } }));
}

// ---------------------------------------------------------------- CORS
function handleCors(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  const origin = req.headers.origin;
  let allowed = false;
  if (origin) {
    if (ALLOW_ALL_ORIGINS) allowed = true;
    else if (CORS_ORIGINS.includes(origin)) allowed = true;
  }
  if (allowed && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Correlation-Id');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(allowed || !origin ? 204 : 403);
    res.end();
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- Dependency checks (readiness)
async function checkDependency(name: string, url: string, timeoutMs = 2000): Promise<{ name: string; status: 'ok' | 'down'; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) return { name, status: 'ok' };
    return { name, status: 'down', error: `HTTP ${res.status}` };
  } catch (e) {
    clearTimeout(timer);
    return { name: name, status: 'down', error: e instanceof Error ? e.message : String(e) };
  }
}

async function readiness(): Promise<{ status: 'ok' | 'degraded'; checks: { name: string; status: string; error?: string }[] }> {
  const checks: { name: string; status: string; error?: string }[] = [];
  const pgUrl = process.env.PG_HEALTH_URL;
  const redisUrl = process.env.REDIS_HEALTH_URL;
  const pgHost = process.env.PGHOST ?? 'localhost';
  const pgPort = process.env.PGPORT ?? '5432';
  const redisHost = process.env.REDIS_HOST ?? 'localhost';
  const redisPort = process.env.REDIS_PORT ?? '6379';

  if (pgUrl) checks.push(await checkDependency('postgres', pgUrl));
  else checks.push({ name: 'postgres', status: 'ok', error: `configured ${pgHost}:${pgPort}` });
  if (redisUrl) checks.push(await checkDependency('redis', redisUrl));
  else checks.push({ name: 'redis', status: 'ok', error: `configured ${redisHost}:${redisPort}` });

  const allOk = checks.every((c) => c.status === 'ok');
  return { status: allOk ? 'ok' : 'degraded', checks };
}

// ---------------------------------------------------------------- Proxy to upstream service
function proxyRequest(req: http.IncomingMessage, res: http.ServerResponse, route: { target: string; upstreamPath: string }, correlationId: string): void {
  const targetUrl = new URL(route.upstreamPath, route.target);
  // Forward hop-by-hop headers stripped; keep correlation id + content-type + authorization.
  const headers: http.OutgoingHttpHeaders = {};
  const auth = req.headers.authorization;
  if (auth) headers.authorization = auth;
  const ct = req.headers['content-type'];
  if (ct) headers['content-type'] = ct;
  headers['x-correlation-id'] = correlationId;
  headers['x-forwarded-for'] = req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '';
  headers['x-forwarded-proto'] = 'http';
  headers['x-forwarded-host'] = req.headers.host ?? '';

  const proxyReq = http.request({
    method: req.method,
    headers,
    hostname: targetUrl.hostname,
    port: targetUrl.port ? Number(targetUrl.port) : (targetUrl.protocol === 'https:' ? 443 : 80),
    path: targetUrl.pathname + targetUrl.search,
    timeout: 10000,
  }, (proxyRes) => {
    res.setHeader('X-Correlation-Id', correlationId);
    res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
    proxyRes.pipe(res);
  });

  proxyReq.on('error', (e) => {
    log('error', 'upstream proxy error', { service: route.target, path: route.upstreamPath, error: e instanceof Error ? e.message : String(e), correlationId });
    errorEnvelope(res, 502, 'BAD_GATEWAY', 'upstream service unavailable', correlationId);
  });
  proxyReq.on('timeout', () => {
    proxyReq.destroy(new Error('upstream request timeout'));
  });

  req.pipe(proxyReq, { end: true });
}

// ---------------------------------------------------------------- HTTP server
const server = http.createServer(async (req, res) => {
  const correlationId = getCorrelationId(req);
  res.setHeader('X-Correlation-Id', correlationId);
  setSecurityHeaders(res);

  const started = Date.now();
  const finish = (status: number) => {
    log('info', 'request', {
      method: req.method,
      path: req.url,
      status,
      durationMs: Date.now() - started,
      correlationId,
    });
  };

  if (handleCors(req, res)) {
    finish(res.statusCode);
    return;
  }

  const url = req.url ?? '/';
  const method = req.method ?? 'GET';
  const pathname = url.split('?')[0];

  // --- Gateway-owned endpoints (no routing to backends) ---
  if (pathname === '/health' || pathname === '/healthz') {
    json(res, 200, { status: 'ok', service: SERVICE, version: VERSION, timestamp: new Date().toISOString() }, correlationId);
    finish(200);
    return;
  }

  if (pathname === '/ready' || pathname === '/readyz') {
    const r = await readiness();
    const code = r.status === 'ok' ? 200 : 503;
    json(res, code, { status: r.status, service: SERVICE, version: VERSION, timestamp: new Date().toISOString(), checks: r.checks }, correlationId);
    finish(code);
    return;
  }

  // Dev-only graceful shutdown endpoint — disabled in production
  if (pathname === '/shutdown' && process.env.NODE_ENV !== 'production' && process.env.ENABLE_SHUTDOWN_ENDPOINT === 'true') {
    json(res, 200, { status: 'shutting down', service: SERVICE }, correlationId);
    finish(200);
    shutdown('HTTP');
    return;
  }

  // --- OpenAPI contracts ---
  if (pathname === '/api/docs') {
    json(res, 200, OPENAPI_AGGREGATE, correlationId);
    finish(200);
    return;
  }
  const openApiMatch = pathname.match(/^\/api\/openapi\/(auth|core|document|notification)$/);
  if (openApiMatch) {
    json(res, 200, OPENAPI_SPECS[openApiMatch[1]], correlationId);
    finish(200);
    return;
  }

  // --- Versioned API routes: /api/v1/<service>/... ---
  const route = routeService(url);
  if (route) {
    // Rate limit per IP on versioned routes.
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket?.remoteAddress ?? 'unknown';
    const rl = rateLimitCheck(clientIp);
    res.setHeader('RateLimit-Limit', String(RATE_LIMIT_MAX));
    res.setHeader('RateLimit-Remaining', String(rl.remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil(rl.resetAt / 1000)));
    if (!rl.allowed) {
      errorEnvelope(res, 429, 'RATE_LIMITED', 'too many requests', correlationId, { 'Retry-After': String(rl.retryAfter ?? 60) });
      finish(429);
      return;
    }

    // Auth validation (skip for public '*' routes).
    const allowed = allowedRolesFor(method, pathname);
    let payload: JwtPayload | undefined;
    if (allowed !== '*') {
      const token = extractBearerToken(req);
      if (!token) {
        errorEnvelope(res, 401, 'UNAUTHORIZED', 'missing bearer token', correlationId);
        finish(401);
        return;
      }
      const result = await jwtValidator.validate(token);
      if (!result.valid) {
        errorEnvelope(res, 401, 'UNAUTHORIZED', result.error ?? 'invalid token', correlationId);
        finish(401);
        return;
      }
      payload = result.payload;
    }

    // RBAC authorization.
    if (!roleAllowed(payload, allowed)) {
      errorEnvelope(res, 403, 'FORBIDDEN', 'insufficient role for this endpoint', correlationId);
      finish(403);
      return;
    }

    // Forward to upstream.
    proxyRequest(req, res, route, correlationId);
    finish(res.statusCode || 0);
    return;
  }

  // --- 404 ---
  errorEnvelope(res, 404, 'NOT_FOUND', 'not found', correlationId);
  finish(404);
});

// ---------------------------------------------------------------- Graceful shutdown
let shuttingDown = false;
export function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  const entry = JSON.stringify({ level: 'info', message: 'shutdown initiated', service: SERVICE, timestamp: new Date().toISOString(), signal }) + '\n';
  process.stdout.write(entry);
  server.closeAllConnections();
  server.close(() => {
    const closedEntry = JSON.stringify({ level: 'info', message: 'server closed', service: SERVICE, timestamp: new Date().toISOString() }) + '\n';
    process.stdout.write(closedEntry);
    setImmediate(() => process.exit(0));
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(PORT, () => {
  log('info', 'listening', { port: PORT });
});

export { server, OPENAPI_SPECS, OPENAPI_AGGREGATE };
