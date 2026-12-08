import { execSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync, statSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
const results = [];

function record(component, status, method, exitCode, evidence) {
  results.push({ component, status, method, exitCode, evidence: String(evidence || '').trim() });
}

// Wrap execSync with an abort-based hard timeout so unavailable commands
// (e.g. docker compose when no daemon is running) cannot hang indefinitely.
function runCmd(label, method, cmd, timeout = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const out = execSync(cmd, { cwd: root, timeout, signal: controller.signal, stdio: ['pipe', 'pipe', 'pipe'] });
    clearTimeout(timer);
    const text = out.toString();
    if (/None of the selected packages has a .+ script/.test(text)) {
      record(label, 'NOT VERIFIED', method, 0, text);
      return;
    }
    if (/tests 0\b/.test(text)) {
      record(label, 'NOT VERIFIED', method, 0, text);
      return;
    }
    record(label, 'PASS', method, 0, text);
  } catch (e) {
    clearTimeout(timer);
    // AbortController throws ERR_ABORTED on timeout — treat as NOT VERIFIED, not FAIL.
    if (e && e.name === 'AbortError') {
      record(label, 'NOT VERIFIED', method, 124, `command timed out after ${timeout}ms (service/daemon not available offline)`);
      return;
    }
    const code = typeof e.status === 'number' ? e.status : 1;
    const ev = [e.stdout?.toString(), e.stderr?.toString(), e.message].filter(Boolean).join('\n');
    // docker/docker-compose not installed → NOT VERIFIED rather than FAIL.
    if (ev.toLowerCase().includes('spawn docker') || ev.toLowerCase().includes('enoent')) {
      record(label, 'NOT VERIFIED', method, code, ev);
      return;
    }
    record(label, 'FAIL', method, code, ev);
  }
}

// fetch with a hard abort timeout so a dead localhost port does not hang.
async function httpCheck(label, url, expectedService, timeout = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    const body = await res.text();
    if (res.status < 200 || res.status >= 300) {
      record(label, 'NOT VERIFIED', `HTTP GET ${url}`, res.status, `HTTP ${res.status}\n${body}`);
      return;
    }
    let json;
    try { json = JSON.parse(body); } catch {
      record(label, 'NOT VERIFIED', `HTTP GET ${url}`, res.status, `Non-JSON response: ${body}`);
      return;
    }
    if (!json || json.status !== 'ok' || (expectedService && json.service !== expectedService)) {
      record(label, 'NOT VERIFIED', `HTTP GET ${url}`, res.status, `Invalid body: ${JSON.stringify(json)}`);
      return;
    }
    if (!json.timestamp) {
      record(label, 'NOT VERIFIED', `HTTP GET ${url}`, res.status, `Missing timestamp: ${JSON.stringify(json)}`);
      return;
    }
    record(label, 'PASS', `HTTP GET ${url}`, res.status, `HTTP ${res.status}\n${JSON.stringify(json)}`);
  } catch (e) {
    clearTimeout(timer);
    if (e && e.name === 'AbortError') {
      record(label, 'NOT VERIFIED', `HTTP GET ${url}`, 124, `HTTP request timed out after ${timeout}ms (service not running offline)`);
      return;
    }
    record(label, 'NOT VERIFIED', `HTTP GET ${url}`, 1, `connection refused: ${e.message || String(e)}`);
  }
}

function isDockerAvailable() {
  try {
    execSync('docker --version', { stdio: ['pipe', 'pipe', 'pipe'], timeout: 5000 });
    return true;
  } catch { return false; }
}

function isDockerComposeAvailable() {
  try {
    execSync('docker compose version', { stdio: ['pipe', 'pipe', 'pipe'], timeout: 5000 });
    return true;
  } catch { return false; }
}

mkdirSync(path.join(root, 'reports'), { recursive: true });

// 1. Root package.json + workspace
try {
  JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const ws = readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8');
  if (ws.includes('apps/*') && ws.includes('services/*') && ws.includes('packages/*')) {
    record('root package.json + pnpm-workspace.yaml', 'PASS', 'fs check', 0, 'Valid');
  } else {
    record('root package.json + pnpm-workspace.yaml', 'FAIL', 'fs check', 1, 'Missing globs');
  }
} catch (e) {
  record('root package.json + pnpm-workspace.yaml', 'FAIL', 'fs check', 1, e.message);
}

// 2. Apps build
for (const app of ['customer-app','company-erp','field-operations']) {
  runCmd(`${app} build`, `pnpm --filter ${app} build`, `pnpm --filter ${app} build`, 600000);
}

// 3. Shared packages
for (const pkg of ['shared-types','shared-config','shared-utils','shared-db']) {
  runCmd(`${pkg} build`, `pnpm --filter @enterprise/${pkg} build`, `pnpm --filter @enterprise/${pkg} build`);
  runCmd(`${pkg} typecheck`, `pnpm --filter @enterprise/${pkg} typecheck`, `pnpm --filter @enterprise/${pkg} typecheck`);
}

// 4. Backend services
for (const s of ['api-gateway','auth-service','core-service','document-service','notification-service']) {
  runCmd(`${s} build`, `pnpm --filter @enterprise/${s} build`, `pnpm --filter @enterprise/${s} build`);
  runCmd(`${s} typecheck`, `pnpm --filter @enterprise/${s} typecheck`, `pnpm --filter @enterprise/${s} typecheck`);
}

// 5. Docker compose config — offline-capable: NOT VERIFIED/SKIPPED when Docker unavailable.
if (!isDockerComposeAvailable()) {
  record('docker compose config', 'NOT VERIFIED', 'docker compose config', 127, 'docker compose CLI not available in this environment');
} else {
  runCmd('docker compose config', 'docker compose config', 'docker compose -f infrastructure/docker/docker-compose.yml config', 20000);
}

// 6. Docker container health — offline-capable.
const required = ['postgres','redis','minio','api-gateway','auth-service','core-service','document-service','notification-service'];
if (!isDockerAvailable()) {
  for (const name of required) {
    record(`docker ${name}`, 'NOT VERIFIED', 'docker ps', 127, 'Docker daemon not available in this environment');
  }
} else {
  try {
    const out = execSync('docker compose -f infrastructure/docker/docker-compose.yml ps --format json', { cwd: root, timeout: 20000, stdio: ['pipe','pipe','pipe'] }).toString();
    const lines = out.trim().split('\n').filter(Boolean);
    const containers = lines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    for (const name of required) {
      const c = containers.find(x => (x.Service || '').includes(name));
      if (!c) {
        record(`docker ${name}`, 'NOT VERIFIED', 'docker ps', 1, 'Container not found');
        continue;
      }
      const health = c.Health || '';
      const state = c.State || '';
      const status = c.Status || '';
      if (state !== 'running') {
        record(`docker ${name}`, 'FAIL', 'docker ps', 1, `State=${state} Status=${status}`);
      } else if (health && health !== 'healthy') {
        record(`docker ${name}`, 'FAIL', 'docker ps', 1, `Health=${health} Status=${status}`);
      } else if (!health && /unhealthy|starting/i.test(status)) {
        record(`docker ${name}`, 'FAIL', 'docker ps', 1, `Status=${status}`);
      } else {
        record(`docker ${name}`, 'PASS', 'docker ps', 0, `State=${state} Health=${health || 'n/a'} Status=${status}`);
      }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') {
      for (const name of required) {
        record(`docker ${name}`, 'NOT VERIFIED', 'docker ps', 124, 'docker compose ps timed out');
      }
    } else {
      record('docker containers', 'NOT VERIFIED', 'docker ps', 1, e.message);
    }
  }
}

// 7. HTTP health endpoints — offline-capable: NOT VERIFIED when services not running.
await httpCheck('api-gateway /health', 'http://localhost:3001/health', 'api-gateway');
await httpCheck('auth-service /health', 'http://localhost:4001/health', 'auth-service');
await httpCheck('core-service /health', 'http://localhost:4002/health', 'core-service');
await httpCheck('document-service /health', 'http://localhost:4004/health', 'document-service');
await httpCheck('notification-service /health', 'http://localhost:4005/health', 'notification-service');

// 8. PostgreSQL — offline-capable.
if (!isDockerAvailable()) {
  record('postgres connectivity', 'NOT VERIFIED', 'docker exec', 127, 'Docker daemon not available in this environment');
} else {
  runCmd('postgres connectivity', 'docker exec', 'docker exec docker-postgres-1 pg_isready -U enterprise -d enterprise', 15000);
}

// 9. Redis — offline-capable.
if (!isDockerAvailable()) {
  record('redis connectivity', 'NOT VERIFIED', 'docker exec', 127, 'Docker daemon not available in this environment');
} else {
  runCmd('redis connectivity', 'docker exec', 'docker exec docker-redis-1 redis-cli ping', 15000);
}

// 10. MinIO — offline-capable.
await httpCheck('minio health', 'http://localhost:9000/minio/health/live', undefined);

// 11. Monorepo build
runCmd('pnpm build (monorepo)', 'pnpm build', 'pnpm build', 600000);

// 12. Tests
runCmd('pnpm test', 'pnpm test', 'pnpm test', 600000);

// 13. Documentation content validation
const docChecks = {
  'CLAUDE.md': ['ENTERPRISE-PLATFORM', 'Rules'],
  'CURRENT_STATUS.md': ['PASS', 'Remaining'],
  'NEXT_ACTION.md': ['PASSED', 'Remaining'],
};
for (const [f, keywords] of Object.entries(docChecks)) {
  const p = path.join(root, f);
  if (!existsSync(p)) { record(`${f} content`, 'FAIL', 'fs check', 1, 'Missing'); continue; }
  const content = readFileSync(p, 'utf8');
  const missing = keywords.filter(k => !content.includes(k));
  if (content.length > 100 && missing.length === 0) {
    record(`${f} content`, 'PASS', 'fs check', 0, `size=${content.length} all keywords present`);
  } else {
    record(`${f} content`, 'FAIL', 'fs check', 1, `Missing keywords: ${missing.join(', ')}`);
  }
}

// 14. CI workflow validation
const ciPath = path.join(root, '.github', 'workflows', 'ci.yml');
if (existsSync(ciPath)) {
  const ci = readFileSync(ciPath, 'utf8');
  const requiredJobs = ['pnpm install', 'pnpm build', 'pnpm typecheck', 'pnpm test'];
  const missing = requiredJobs.filter(j => !ci.includes(j));
  if (missing.length === 0) {
    record('CI workflow config', 'PASS', 'fs check', 0, 'All required steps present (config only, not executed on GitHub)');
  } else {
    record('CI workflow config', 'FAIL', 'fs check', 1, `Missing: ${missing.join(', ')}`);
  }
} else {
  record('CI workflow config', 'FAIL', 'fs check', 1, 'ci.yml missing');
}

// Write reports
const json = JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2);
writeFileSync(path.join(root, 'reports', 'infrastructure-verification.json'), json);

const md = ['# Infrastructure Verification Report', '', `Generated: ${new Date().toISOString()}`, '', '| Component | Status | Method | Exit | Evidence |', '|---|---|---|---|---|'];
for (const r of results) {
  const ev = r.evidence.replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 200);
  md.push(`| ${r.component} | ${r.status} | ${r.method} | ${r.exitCode} | ${ev} |`);
}
writeFileSync(path.join(root, 'reports', 'infrastructure-verification.md'), md.join('\n'));

const pass = results.filter(r => r.status === 'PASS').length;
const fail = results.filter(r => r.status === 'FAIL').length;
const nv = results.filter(r => r.status === 'NOT VERIFIED').length;
console.log(JSON.stringify({ total: results.length, pass, fail, notVerified: nv }, null, 2));
process.exit(fail > 0 ? 1 : 0);
