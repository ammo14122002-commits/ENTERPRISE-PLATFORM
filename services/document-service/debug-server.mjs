// Debug script to test server manually
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

const PORT = 4804;
const JWT_SECRET = 'test-secret-do-not-use-in-prod';
const DB = {
  host: 'localhost',
  port: 5432,
  database: 'enterprise_test',
  user: 'enterprise',
  password: 'enterprise',
};

function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ iss: 'auth-service', iat: now, exp: now + 300, ...payload })).toString('base64url');
  const signingInput = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

const serverProc = spawn('node', ['dist/index.js'], {
  env: { ...process.env, PORT: String(PORT), JWT_SECRET, NODE_ENV: '', PGHOST: DB.host, PGPORT: String(DB.port), PGDATABASE: DB.database, PGUSER: DB.user, PGPASSWORD: DB.password },
  stdio: ['ignore', 'pipe', 'pipe'],
});

serverProc.stdout.on('data', (data) => {
  console.log(`SERVER STDOUT: ${data}`);
});

serverProc.stderr.on('data', (data) => {
  console.log(`SERVER STDERR: ${data}`);
});

serverProc.on('close', (code) => {
  console.log(`Server exited with code ${code}`);
});

// Wait for server to start
setTimeout(async () => {
  console.log('\n--- Testing Customer with membership (doc 001, Tenant A) ---');
  const token1 = signToken({ sub: 'cust-a-1', role: 'Customer', tenantId: '00000000-0000-0000-0000-00000000000a' });
  const res1 = await fetch(`http://localhost:${PORT}/api/v1/document/files/00000000-3333-0000-0000-000000000001/url`, {
    headers: { authorization: `Bearer ${token1}` },
  });
  console.log(`Status: ${res1.status}`);
  console.log(`Body: ${await res1.text()}`);

  console.log('\n--- Testing Owner/Super Admin (doc 003, Tenant B) ---');
  const token2 = signToken({ sub: 'owner-a-1', role: 'Owner/Super Admin', tenantId: '00000000-0000-0000-0000-00000000000a' });
  const res2 = await fetch(`http://localhost:${PORT}/api/v1/document/files/00000000-3333-0000-0000-000000000003/url`, {
    headers: { authorization: `Bearer ${token2}` },
  });
  console.log(`Status: ${res2.status}`);
  console.log(`Body: ${await res2.text()}`);

  console.log('\n--- Testing General Manager (doc 001, Tenant A) ---');
  const token3 = signToken({ sub: 'gm-b-1', role: 'General Manager', tenantId: '00000000-0000-0000-0000-00000000000b' });
  const res3 = await fetch(`http://localhost:${PORT}/api/v1/document/files/00000000-3333-0000-0000-000000000001/url`, {
    headers: { authorization: `Bearer ${token3}` },
  });
  console.log(`Status: ${res3.status}`);
  console.log(`Body: ${await res3.text()}`);

  serverProc.kill('SIGTERM');
}, 2000);