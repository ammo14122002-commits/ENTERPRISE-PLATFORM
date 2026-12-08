import { spawn } from 'node:child_process';

const PORT = 3097;
const child = spawn(process.execPath, ['dist/index.js'], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stdout = '';
let stderr = '';
child.stdout.on('data', (d) => { stdout += d.toString(); });
child.stderr.on('data', (d) => { stderr += d.toString(); });

let exitCode = null;
let exitSignal = null;
let exited = false;
child.on('exit', (code, signal) => {
  exitCode = code;
  exitSignal = signal;
  exited = true;
});
child.on('error', (err) => {
  console.error('SPAWN ERROR:', err.message);
});

// Wait for server readiness
const ready = await (async () => {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (res.ok) return true;
    } catch {}
    if (exited) return false;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
})();

// Add a small delay to ensure signal handler is registered
await new Promise(r => setTimeout(r, 500));

console.log('=== STARTUP ===');
console.log('ready:', ready);
console.log('stdout:', stdout.trim());

if (!ready) {
  console.log('STARTUP: FAILED');
  try { child.kill('SIGKILL'); } catch {}
  process.exit(1);
}

// Send SIGINT (CTRL_C_EVENT on Windows) to the exact child
// On Windows, child.kill('SIGTERM') terminates immediately without handler execution
console.log('Sending SIGINT to PID', child.pid);
child.kill('SIGINT');

// Bounded wait for exit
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

console.log('=== RESULT ===');
console.log('graceful:', graceful);
console.log('TEST:', pass ? 'PASSED' : 'FAILED');
process.exit(pass ? 0 : 1);
