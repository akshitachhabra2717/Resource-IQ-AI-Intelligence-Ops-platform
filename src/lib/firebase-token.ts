import { createPublicKey, verify as verifySignature } from 'node:crypto';
import firebaseConfig from '../../firebase-applet-config.json';

const CERT_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const DEFAULT_CACHE_MS = 60 * 60 * 1000;

export interface FirebaseTokenClaims {
  uid: string;
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  [claim: string]: unknown;
}

export interface VerifyFirebaseTokenOptions {
  projectId?: string;
  /** Injected certificate source, mainly for tests. Returns kid -> PEM certificate/key. */
  getCerts?: () => Promise<Record<string, string>>;
  now?: () => number;
  clockSkewSeconds?: number;
}

export function getFirebaseProjectId(): string {
  return firebaseConfig.projectId;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

async function fetchGoogleCerts(): Promise<{ certs: Record<string, string>; cacheMs: number }> {
  const response = await fetch(CERT_URL, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) {
    throw new Error(`Unable to fetch Firebase signing certificates (HTTP ${response.status}).`);
  }
  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get('cache-control') ?? '';
  const maxAge = /max-age=(\d+)/i.exec(cacheControl);
  const cacheMs = maxAge
    ? Math.min(Number(maxAge[1]) * 1000, 24 * DEFAULT_CACHE_MS)
    : DEFAULT_CACHE_MS;
  return { certs, cacheMs };
}

async function defaultGetCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }
  const { certs, cacheMs } = await fetchGoogleCerts();
  certCache = { certs, expiresAt: now + cacheMs };
  return certs;
}

export interface DecodedJwtParts {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signingInput: string;
  signature: Buffer;
}

/** Split a compact JWT into its parts without verifying anything. */
export function parseJwt(token: string): DecodedJwtParts | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!header || typeof header !== 'object') return null;
    if (!payload || typeof payload !== 'object') return null;
    return {
      header: header as Record<string, unknown>,
      payload: payload as Record<string, unknown>,
      signingInput: `${parts[0]}.${parts[1]}`,
      signature: Buffer.from(parts[2], 'base64url'),
    };
  } catch {
    return null;
  }
}

/**
 * Verifies a Firebase Auth ID token locally against Google's public signing
 * certificates. This validates the same claims Firebase Admin SDK checks
 * (issuer, audience, subject, expiry, issue time, RS256 signature) but does not
 * require a service-account credential file in the runtime environment.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options: VerifyFirebaseTokenOptions = {},
): Promise<FirebaseTokenClaims> {
  const projectId = options.projectId ?? getFirebaseProjectId();
  const nowMs = (options.now ?? Date.now)();
  const skew = options.clockSkewSeconds ?? 60;

  const parsed = parseJwt(token);
  if (!parsed) {
    throw new Error('Malformed token.');
  }
  const { header, payload, signingInput, signature } = parsed;

  if (header.alg !== 'RS256') {
    throw new Error('Unsupported token algorithm.');
  }
  const kid = typeof header.kid === 'string' ? header.kid : '';
  if (!kid) {
    throw new Error('Token is missing a signing key id.');
  }

  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer does not match this Firebase project.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Token audience does not match this Firebase project.');
  }
  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (!sub || sub.length > 128) {
    throw new Error('Token has an invalid subject.');
  }

  const nowSec = Math.floor(nowMs / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : NaN;
  if (!Number.isFinite(exp) || exp <= nowSec - skew) {
    throw new Error('Token has expired.');
  }
  const iat = typeof payload.iat === 'number' ? payload.iat : NaN;
  if (!Number.isFinite(iat) || iat > nowSec + skew) {
    throw new Error('Token was issued in the future.');
  }
  const authTime = payload.auth_time;
  if (authTime !== undefined && (typeof authTime !== 'number' || authTime > nowSec + skew)) {
    throw new Error('Token has an invalid auth_time.');
  }

  const getCerts = options.getCerts ?? defaultGetCerts;
  let certs = await getCerts();
  let cert = certs[kid];
  if (!cert) {
    certs = await getCerts();
    cert = certs[kid];
  }
  if (!cert) {
    throw new Error('Unknown token signing key.');
  }

  let publicKey;
  try {
    publicKey = createPublicKey(cert);
  } catch {
    throw new Error('Unable to parse token signing certificate.');
  }
  const valid = verifySignature('RSA-SHA256', Buffer.from(signingInput), publicKey, signature);
  if (!valid) {
    throw new Error('Token signature is invalid.');
  }

  return { ...payload, uid: sub, sub } as FirebaseTokenClaims;
}
