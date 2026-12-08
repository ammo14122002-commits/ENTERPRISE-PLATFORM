import crypto from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createJwtVerifier,
  signJwt,
  verifyJwt,
  base64Url,
  base64UrlToBuffer,
  decodePayload,
  keyId,
} from '../dist/index.js';

const SECRET = 'test-secret-do-not-use-in-prod';
const ISSUER = 'auth-service';
const PREVIOUS_SECRET = 'previous-test-secret';

test('base64Url encoding/decoding roundtrip', () => {
  const input = 'hello world';
  const encoded = base64Url(input);
  const decoded = Buffer.from(encoded, 'base64url').toString('utf8');
  assert.equal(decoded, input);
});

test('base64UrlToBuffer handles valid and invalid', () => {
  assert.ok(base64UrlToBuffer('dGVzdA')?.length);
  assert.equal(base64UrlToBuffer('not-base64!@#'), null);
});

test('decodePayload works', () => {
  const obj = { foo: 'bar', num: 42 };
  const encoded = base64Url(JSON.stringify(obj));
  const decoded = decodePayload(encoded);
  assert.deepEqual(decoded, obj);
  assert.equal(decodePayload('invalid'), null);
});

test('keyId is deterministic', () => {
  assert.equal(keyId(SECRET), keyId(SECRET));
  assert.equal(keyId(SECRET).length, 8);
  assert.notEqual(keyId(SECRET), keyId(PREVIOUS_SECRET));
});

test('signJwt produces valid JWT', () => {
  const token = signJwt({ payload: { sub: 'user1', role: 'Customer' }, secret: SECRET, issuer: ISSUER, ttlSeconds: 900 });
  const parts = token.split('.');
  assert.equal(parts.length, 3);
  const payload = decodePayload(parts[1]);
  assert.equal(payload?.sub, 'user1');
  assert.equal(payload?.role, 'Customer');
  assert.equal(payload?.iss, ISSUER);
  assert.ok(payload?.exp);
  assert.ok(payload?.iat);
});

test('HS256 verifier validates correct token', async () => {
  const verifier = createJwtVerifier({ currentSecret: SECRET, issuer: ISSUER });
  const token = signJwt({ payload: { sub: 'user1', role: 'Customer' }, secret: SECRET, issuer: ISSUER, ttlSeconds: 900 });
  const result = await verifyJwt(verifier, token);
  assert.equal(result.valid, true);
  assert.equal(result.payload?.sub, 'user1');
  assert.equal(result.payload?.role, 'Customer');
});

test('HS256 verifier rejects wrong signature', async () => {
  const verifier = createJwtVerifier({ currentSecret: SECRET, issuer: ISSUER });
  const token = signJwt({ payload: { sub: 'user1' }, secret: 'wrong-secret', issuer: ISSUER, ttlSeconds: 900 });
  const result = await verifyJwt(verifier, token);
  assert.equal(result.valid, false);
  assert.equal(result.error, 'invalid signature');
});

test('HS256 verifier rejects expired token', async () => {
  const verifier = createJwtVerifier({ currentSecret: SECRET, issuer: ISSUER });
  const token = signJwt({ payload: { sub: 'user1' }, secret: SECRET, issuer: ISSUER, ttlSeconds: -10 });
  const result = await verifyJwt(verifier, token);
  assert.equal(result.valid, false);
  assert.equal(result.error, 'token expired');
});

test('HS256 verifier rejects wrong issuer', async () => {
  const verifier = createJwtVerifier({ currentSecret: SECRET, issuer: ISSUER });
  const token = signJwt({ payload: { sub: 'user1' }, secret: SECRET, issuer: 'other-issuer', ttlSeconds: 900 });
  const result = await verifyJwt(verifier, token);
  assert.equal(result.valid, false);
  assert.equal(result.error, 'invalid issuer');
});

test('HS256 verifier rejects malformed token', async () => {
  const verifier = createJwtVerifier({ currentSecret: SECRET, issuer: ISSUER });
  const result = await verifyJwt(verifier, 'not.a');
  assert.equal(result.valid, false);
  assert.equal(result.error, 'malformed token');
});

test('HS256 key rotation: accepts token signed with previous secret', async () => {
  const verifier = createJwtVerifier({
    currentSecret: SECRET,
    previousSecret: PREVIOUS_SECRET,
    issuer: ISSUER,
  });
  const token = signJwt({ payload: { sub: 'user1' }, secret: PREVIOUS_SECRET, issuer: ISSUER, ttlSeconds: 900 });
  const result = await verifyJwt(verifier, token);
  assert.equal(result.valid, true);
  assert.equal(result.payload?.sub, 'user1');
});

test('HS256 JWKS exposes kid but not secret', async () => {
  const verifier = createJwtVerifier({ currentSecret: SECRET, issuer: ISSUER });
  const jwks = verifier.getJwks ? verifier.getJwks() : verifier['getJwks']?.();
  assert.ok(jwks.keys);
  assert.equal(jwks.keys.length, 1);
  const key = jwks.keys[0];
  assert.equal(key.kty, 'oct');
  assert.equal(key.alg, 'HS256');
  assert.equal(key.use, 'sig');
  assert.ok(key.kid);
  assert.equal(key.k, undefined, 'symmetric secret k must not be exposed');
});

test('Dev bypass accepts any well-formed JWT without signature verification', async () => {
  const verifier = createJwtVerifier({ devBypass: true, issuer: ISSUER });
  const token = signJwt({ payload: { sub: 'user1' }, secret: 'any-secret', issuer: ISSUER, ttlSeconds: 900 });
  const result = await verifyJwt(verifier, token);
  assert.equal(result.valid, true);
  assert.equal(result.payload?.sub, 'user1');
  assert.equal(result.error, 'dev bypass: signature not verified');
});

test('Dev bypass still rejects expired token', async () => {
  const verifier = createJwtVerifier({ devBypass: true, issuer: ISSUER });
  const token = signJwt({ payload: { sub: 'user1' }, secret: SECRET, issuer: ISSUER, ttlSeconds: -10 });
  const result = await verifyJwt(verifier, token);
  assert.equal(result.valid, false);
  assert.equal(result.error, 'token expired');
});

test('RS256 verifier with PEM public key', async () => {
  // Generate a key pair for testing
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64Url(JSON.stringify({ iss: ISSUER, iat: now, exp: now + 900, sub: 'user1' }));
  const signingInput = `${header}.${body}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey);
  const token = `${signingInput}.${base64Url(sig)}`;

  const verifier = createJwtVerifier({ algorithm: 'RS256', publicKey, issuer: ISSUER });
  const result = await verifyJwt(verifier, token);
  assert.equal(result.valid, true);
  assert.equal(result.payload?.sub, 'user1');
});

test('createJwtVerifier throws without required config', () => {
  assert.throws(() => createJwtVerifier({}), { message: /HS256 requires currentSecret/ });
  assert.throws(() => createJwtVerifier({ algorithm: 'RS256' }), { message: /RS256 requires publicKey/ });
});