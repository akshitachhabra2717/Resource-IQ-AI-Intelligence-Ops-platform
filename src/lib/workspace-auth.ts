import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_KEYLEN = 64;

/** Hash a password with a random salt using scrypt. Format: scrypt$salt$hash */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  if (expected.length !== SCRYPT_KEYLEN) return false;
  const actual = scryptSync(password, salt, SCRYPT_KEYLEN);
  return timingSafeEqual(actual, expected);
}

export const WORKSPACE_SESSION_ISSUER = 'resourceiq-workspace';
export const WORKSPACE_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface WorkspaceSessionClaims {
  uid: string;
  sub: string;
  email: string;
  iss: typeof WORKSPACE_SESSION_ISSUER;
  iat: number;
  exp: number;
}

/** Issue a signed workspace session token (HS256 JWT shape). */
export function signWorkspaceSession(
  input: { uid: string; email: string },
  secret: string,
  nowMs: number = Date.now(),
): string {
  const iat = Math.floor(nowMs / 1000);
  const claims: WorkspaceSessionClaims = {
    uid: input.uid,
    sub: input.uid,
    email: input.email.toLowerCase(),
    iss: WORKSPACE_SESSION_ISSUER,
    iat,
    exp: iat + WORKSPACE_SESSION_TTL_SECONDS,
  };
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function verifyWorkspaceSession(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): WorkspaceSessionClaims {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed workspace session token.');
  }
  const [header, body, signature] = parts;

  let headerJson: { alg?: unknown } | null;
  let payload: { iss?: unknown; sub?: unknown; email?: unknown; iat?: unknown; exp?: unknown } | null;
  try {
    headerJson = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Malformed workspace session token.');
  }
  if (!headerJson || headerJson.alg !== 'HS256') {
    throw new Error('Unsupported workspace session algorithm.');
  }
  if (!payload) {
    throw new Error('Malformed workspace session token.');
  }

  const expected = createHmac('sha256', secret).update(`${header}.${body}`).digest();
  const provided = Buffer.from(signature, 'base64url');
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    throw new Error('Invalid workspace session signature.');
  }
  if (payload.iss !== WORKSPACE_SESSION_ISSUER) {
    throw new Error('Invalid workspace session issuer.');
  }
  const nowSec = Math.floor(nowMs / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Workspace session has expired.');
  }
  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  if (!uid) {
    throw new Error('Workspace session is missing a subject.');
  }

  return {
    uid,
    sub: uid,
    email: typeof payload.email === 'string' ? payload.email : '',
    iss: WORKSPACE_SESSION_ISSUER,
    iat: typeof payload.iat === 'number' ? payload.iat : 0,
    exp: payload.exp,
  };
}
