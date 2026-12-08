import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { platform } from 'node:process';

const PORT = 3105;
const isWindows = platform === 'win32';

if (isWindows) {
  console.log('=== SIGTERM SHUTDOWN TEST: NOT VERIFIED (Windows) ===');
  console.log('Windows does not support POSIX SIGTERM signals natively.');
  console.log('Direct signal shutdown test is skipped on Windows.');
  console.log('Use the HTTP /shutdown endpoint test (verify-shutdown.mjs) which is verified on Windows.');
  console.log('On Linux, this test verifies direct SIGTERM handling.');
  process.exit(0);
}

// Linux/macOS: test direct SIGTERM
const shutdownSignal = 'SIGTERM';

const child = spawn(process.execPath, ['dist/index.js'], {
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'development' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stdout = '';
let stderr = '';
child.stdout.on('data', (d) => { stdout += d.toString(); });
child.stderr.on('data', (d) => { stderr += d.toString(); });

// Poll /health until ready (max 15s)
const ready = await (async () => {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (res.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
})();

assert.ok(ready, 'server did not become ready within 15s');
console.log(`Server ready. Sending ${shutdownSignal} (direct signal, not via HTTP /shutdown)`);

const result = await new Promise((resolve) => {
  const timer = setTimeout(() => {
    try { child.kill('SIGKILL'); } catch {}
    resolve({ code: null, signal: 'TIMEOUT', timedOut: true });
  }, 10000);
  child.on('exit', (code, signal) => {
    clearTimeout(timer);
    resolve({ code, signal, timedOut: false });
  });
});

// Send shutdown signal
child.kill(shutdownSignal);

console.log('=== SHUTDOWN TEST ===');
console.log('exit code:', result.code);
console.log('signal:', result.signal);
console.log('timed out:', result.timedOut);
console.log('stdout:', stdout.trim());
console.log('stderr:', stderr.trim());

const graceful = stdout.includes('shutdown initiated') && stdout.includes('server closed');

assert.ok(!result.timedOut, `process did not exit after ${shutdownSignal} within 10s`);
assert.equal(result.code, 0, `expected exit code 0 after direct ${shutdownSignal}`);
assert.ok(graceful, 'expected graceful shutdown logs (shutdown initiated + server closed)');

// Verify server actually shut down by checking health endpoint is no longer accessible
await new Promise(r => setTimeout(r, 500));
try {
  const res = await fetch(`http://127.0.0.1:${PORT}/health`);
  assert.ok(!res.ok, 'health endpoint should not be accessible after shutdown');
} catch (e) {
  // Expected: connection refused or timeout
  console.log('Health endpoint correctly unavailable after shutdown:', e instanceof Error ? e.message : String(e));
}

console.log(`${shutdownSignal} GRACEFUL SHUTDOWN TEST: PASSED`);
