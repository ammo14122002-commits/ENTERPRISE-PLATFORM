import crypto from 'node:crypto';

// ----------------------------------------------------------- Types
export interface JwtPayload {
  sub?: string;
  role?: string;
  roles?: string[];
  exp?: number;
  iat?: number;
  iss?: string;
  [key: string]: unknown;
}

export interface JwtResult {
  valid: boolean;
  payload?: JwtPayload;
  error?: string;
}

export interface JwtHeader {
  alg?: string;
  typ?: string;
  kid?: string;
  [key: string]: unknown;
}

export type JwtAlgorithm = 'HS256' | 'RS256';

export interface JwtVerifierOptions {
  /** Current signing secret (HS256) */
  currentSecret?: string;
  /** Previous signing secret for rotation (HS256) */
  previousSecret?: string;
  /** PEM public key for RS256 verification */
  publicKey?: string;
  /** Expected issuer */
  issuer?: string;
  /** Dev-only bypass: skip signature verification */
  devBypass?: boolean;
  /** Algorithm to use (defaults to HS256 if currentSecret, RS256 if publicKey) */
  algorithm?: JwtAlgorithm;
}

// ----------------------------------------------------------- Utilities
export function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export function base64UrlToBuffer(input: string): Buffer | null {
  try {
    // Strict: only valid base64url alphabet characters allowed
    if (!/^[A-Za-z0-9_-]*$/.test(input)) return null;
    const buf = Buffer.from(input, 'base64url');
    // Round-trip check: re-encode (no padding) must match the normalized input
    const normalized = input.replace(/=+$/, '');
    if (buf.toString('base64url').replace(/=+$/, '') !== normalized) return null;
    return buf;
  } catch {
    return null;
  }
}

export function decodePayload<T>(b64url: string): T | null {
  try {
    return JSON.parse(Buffer.from(b64url, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function decodeHeader(b64url: string): JwtHeader | null {
  return decodePayload<JwtHeader>(b64url);
}

export function keyId(secret: string): string {
  return base64Url(crypto.createHash('sha256').update(secret).digest()).slice(0, 8);
}

// ----------------------------------------------------------- Verifier implementations
abstract class JwtVerifier {
  protected issuer: string;

  constructor(issuer: string) {
    this.issuer = issuer;
  }

  abstract verify(token: string): JwtResult;

  protected checkClaims(payload: JwtPayload): JwtResult {
    if (payload.exp && Date.now() >= payload.exp * 1000) {
      return { valid: false, error: 'token expired' };
    }
    if (payload.iss && payload.iss !== this.issuer) {
      return { valid: false, error: 'invalid issuer' };
    }
    return { valid: true, payload };
  }
}

class Hs256Verifier extends JwtVerifier {
  private secrets: string[];

  constructor(
    issuer: string,
    currentSecret: string,
    previousSecret?: string
  ) {
    super(issuer);
    this.secrets = [currentSecret, previousSecret].filter((s): s is string => Boolean(s));
    if (this.secrets.length === 0) {
      throw new Error('HS256 requires at least one secret');
    }
  }

  verify(token: string): JwtResult {
    const parts = token.split('.');
    if (parts.length !== 3) return { valid: false, error: 'malformed token' };
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const sigBuf = base64UrlToBuffer(sigB64);
    if (!sigBuf) return { valid: false, error: 'invalid signature encoding' };

    let verified = false;
    for (const secret of this.secrets) {
      const expected = crypto.createHmac('sha256', secret).update(signingInput).digest();
      const expectedBuf = Buffer.from(expected);
      if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        verified = true;
        break;
      }
    }
    if (!verified) return { valid: false, error: 'invalid signature' };

    const payload = decodePayload<JwtPayload>(payloadB64);
    if (!payload) return { valid: false, error: 'invalid payload' };
    return this.checkClaims(payload);
  }

  getCurrentKid(): string {
    return keyId(this.secrets[0]);
  }

  getJwks(): Record<string, unknown> {
    return {
      keys: [{ kid: this.getCurrentKid(), kty: 'oct', use: 'sig', alg: 'HS256' }],
      version: new Date().toISOString(),
    };
  }
}

class Rs256Verifier extends JwtVerifier {
  private publicKey: string;

  constructor(issuer: string, publicKey: string) {
    super(issuer);
    this.publicKey = publicKey;
  }

  verify(token: string): JwtResult {
    const parts = token.split('.');
    if (parts.length !== 3) return { valid: false, error: 'malformed token' };
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const sig = base64UrlToBuffer(sigB64);
    if (!sig) return { valid: false, error: 'invalid signature encoding' };

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signingInput);
    verifier.end();

    let valid = false;
    try {
      valid = verifier.verify(this.publicKey, sig);
    } catch {
      valid = false;
    }
    if (!valid) return { valid: false, error: 'invalid signature' };

    const payload = decodePayload<JwtPayload>(payloadB64);
    if (!payload) return { valid: false, error: 'invalid payload' };
    return this.checkClaims(payload);
  }
}

class DevBypassVerifier extends JwtVerifier {
  verify(token: string): JwtResult {
    const parts = token.split('.');
    if (parts.length !== 3) return { valid: false, error: 'malformed token' };
    const payload = decodePayload<JwtPayload>(parts[1]);
    if (!payload) return { valid: false, error: 'invalid payload' };
    const claimCheck = this.checkClaims(payload);
    if (!claimCheck.valid) return claimCheck;
    return { valid: true, payload, error: 'dev bypass: signature not verified' };
  }
}

// ----------------------------------------------------------- Factory & Public API
export function createJwtVerifier(options: JwtVerifierOptions): JwtVerifier {
  const issuer = options.issuer ?? 'auth-service';

  if (options.devBypass) {
    console.warn('[jwt] DEV BYPASS enabled — signature verification DISABLED (dev only)');
    return new DevBypassVerifier(issuer);
  }

  if (options.algorithm === 'RS256' || options.publicKey) {
    if (!options.publicKey) {
      throw new Error('RS256 requires publicKey');
    }
    return new Rs256Verifier(issuer, options.publicKey);
  }

  if (!options.currentSecret) {
    throw new Error('HS256 requires currentSecret');
  }
  return new Hs256Verifier(issuer, options.currentSecret, options.previousSecret);
}

// ----------------------------------------------------------- Signing (issuer side)
export interface SignJwtOptions {
  payload: Record<string, unknown>;
  secret: string;
  issuer?: string;
  ttlSeconds?: number;
  kid?: string;
}

export function signJwt(options: SignJwtOptions): string {
  const { payload, secret, issuer = 'auth-service', ttlSeconds = 900, kid } = options;
  const keyIdValue = kid ?? keyId(secret);
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: keyIdValue }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64Url(
    JSON.stringify({
      iss: issuer,
      iat: now,
      exp: now + ttlSeconds,
      ...payload,
    })
  );
  const signingInput = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', secret).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

// ----------------------------------------------------------- High-level convenience
export interface JwtValidationResult {
  valid: boolean;
  payload?: JwtPayload;
  error?: string;
}

/**
 * Verify a JWT using the provided verifier.
 * Convenience wrapper for simple use cases.
 */
export async function verifyJwt(verifier: JwtVerifier, token: string): Promise<JwtValidationResult> {
  return verifier.verify(token);
}