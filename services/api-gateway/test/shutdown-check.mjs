import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const PORT = 3096;
const child = spawn(process.execPath, ['dist/index.js'], {
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'development', ENABLE_SHUTDOWN_ENDPOINT: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stdout = '';
let stderr = '';
child.stdout.on('data', (d) => { stdout += d.toString(); });
child.stderr.on('data', (d) => { stderr += d.toString(); });

// Poll /health until ready (max 10s)
const ready = await (async () => {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (res.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
})();

assert.ok(ready, 'server did not become ready within 10s');
console.log('Server ready. POST /shutdown');

const shutdownRes = await fetch(`http://127.0.0.1:${PORT}/shutdown`, { method: 'POST' });
console.log('Shutdown endpoint response:', shutdownRes.status);
assert.equal(shutdownRes.status, 200);

const body = await shutdownRes.json();
assert.equal(body.status, 'shutting down');

// Bounded wait for exit after HTTP-triggered shutdown
const result = await new Promise((resolve) => {
  const timer = setTimeout(() => {
    try { child.kill('SIGKILL'); } catch {}
    resolve({ code: null, signal: 'TIMEOUT', timedOut: true });
  }, 5000);
  child.on('exit', (code, signal) => {
    clearTimeout(timer);
    resolve({ code, signal, timedOut: false });
  });
});

console.log('=== SHUTDOWN ===');
console.log('exit code:', result.code);
console.log('signal:', result.signal);
console.log('timed out:', result.timedOut);
console.log('stdout:', stdout.trim());
console.log('stderr:', stderr.trim());

const graceful = stdout.includes('shutdown initiated') && stdout.includes('server closed');
const pass = !result.timedOut && result.code === 0 && graceful;

assert.equal(result.code, 0, 'expected exit code 0');
assert.ok(graceful, 'expected graceful shutdown log');
console.log('GRACEFUL SHUTDOWN TEST: PASSED');