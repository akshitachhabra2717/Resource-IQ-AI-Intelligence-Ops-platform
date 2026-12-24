import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync, createSign, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  hashPassword,
  verifyPassword,
  signWorkspaceSession,
  verifyWorkspaceSession,
  WORKSPACE_SESSION_ISSUER,
} from '../src/lib/workspace-auth.ts';
import { verifyFirebaseIdToken } from '../src/lib/firebase-token.ts';

test('passwords are salted, hashed, and verified without storing plaintext', () => {
  const hash = hashPassword('CorrectHorse1');
  assert.match(hash, /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
  assert.ok(!hash.includes('CorrectHorse1'));
  assert.notEqual(hash, hashPassword('CorrectHorse1'), 'same password must get a different salt');
  assert.equal(verifyPassword('CorrectHorse1', hash), true);
  assert.equal(verifyPassword('CorrectHorse2', hash), false);
  assert.equal(verifyPassword('CorrectHorse1', 'not-a-valid-hash'), false);
});

test('workspace session tokens round-trip and reject tampering or wrong secrets', () => {
  const secret = randomBytes(32).toString('hex');
  const token = signWorkspaceSession({ uid: 'local:user-1', email: 'user@example.com' }, secret);

  const claims = verifyWorkspaceSession(token, secret);
  assert.equal(claims.uid, 'local:user-1');
  assert.equal(claims.email, 'user@example.com');
  assert.equal(claims.iss, WORKSPACE_SESSION_ISSUER);

  assert.throws(() => verifyWorkspaceSession(token, randomBytes(32).toString('hex')));
  const [header, payload, signature] = token.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), uid: 'local:admin' }),
  ).toString('base64url');
  assert.throws(() => verifyWorkspaceSession(`${header}.${forgedPayload}.${signature}`, secret));
  assert.throws(() => verifyWorkspaceSession('garbage', secret));
});

test('Firebase ID tokens are verified cryptographically against Google certs', async () => {
  const projectId = 'test-project';
  const kid = 'test-key-1';
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const certs = {
    [kid]: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };

  const makeToken = (overrides: Record<string, unknown> = {}, signingKid = kid) => {
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: signingKid, typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: 'firebase-uid-1',
        user_id: 'firebase-uid-1',
        iat: now - 10,
        exp: now + 3600,
        email: 'person@example.com',
        email_verified: true,
        ...overrides,
      }),
    ).toString('base64url');
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    const signature = signer.sign(privateKey).toString('base64url');
    return `${header}.${payload}.${signature}`;
  };

  const decoded = await verifyFirebaseIdToken(makeToken(), {
    projectId,
    getCerts: async () => certs,
  });
  assert.equal(decoded.uid, 'firebase-uid-1');
  assert.equal(decoded.email, 'person@example.com');

  // Expired token must be rejected.
  await assert.rejects(
    verifyFirebaseIdToken(makeToken({ exp: Math.floor(Date.now() / 1000) - 60 }), {
      projectId,
      getCerts: async () => certs,
    }),
  );

  // Wrong audience must be rejected.
  await assert.rejects(
    verifyFirebaseIdToken(makeToken({ aud: 'other-project' }), {
      projectId,
      getCerts: async () => certs,
    }),
  );

  // Unknown signing key must be rejected.
  await assert.rejects(
    verifyFirebaseIdToken(makeToken({}, 'unknown-kid'), { projectId, getCerts: async () => certs }),
  );

  // A token signed by a different key with a known kid must be rejected.
  const { privateKey: otherKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const now = Math.floor(Date.now() / 1000);
  const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      iss: `https://securetoken.google.com/${projectId}`,
      aud: projectId,
      sub: 'attacker',
      iat: now - 5,
      exp: now + 3600,
    }),
  ).toString('base64url');
  const s = createSign('RSA-SHA256');
  s.update(`${h}.${p}`);
  const forged = `${h}.${p}.${s.sign(otherKey).toString('base64url')}`;
  await assert.rejects(verifyFirebaseIdToken(forged, { projectId, getCerts: async () => certs }));
});

test('sign-in works end to end through the API without Firebase OAuth or Cloud SQL', async () => {
  const port = 34000 + Math.floor(Math.random() * 1000);
  const base = `http://127.0.0.1:${port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resourceiq-test-'));
  const secret = randomBytes(32).toString('hex');

  const server: ChildProcess = spawn('node_modules/.bin/tsx', ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      API_ONLY: 'true',
      PGLITE_DIR: dataDir,
      RESOURCEIQ_SESSION_SECRET: secret,
      SQL_HOST: '',
      SQL_USER: '',
      SQL_PASSWORD: '',
      SQL_DB_NAME: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverLogs = '';
  server.stdout?.on('data', (chunk) => {
    serverLogs += String(chunk);
  });
  server.stderr?.on('data', (chunk) => {
    serverLogs += String(chunk);
  });

  const waitForHealth = async () => {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (server.exitCode !== null) {
        throw new Error(`Server exited early (${server.exitCode}): ${serverLogs}`);
      }
      try {
        const res = await fetch(`${base}/api/health`);
        if (res.ok) {
          const health = (await res.json()) as { ok: boolean; storage: string };
          if (health.ok) return health;
        }
      } catch {
        // not up yet
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`Server did not become healthy in time: ${serverLogs}`);
  };

  try {
    const health = await waitForHealth();
    assert.equal(health.storage, 'embedded', 'sign-in must not depend on Cloud SQL credentials');

    // Register the workspace admin account.
    const registerRes = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Ananya Verma',
        email: 'ananya@example.com',
        password: 'ResourceIQ#2026',
      }),
    });
    assert.equal(registerRes.status, 201, `register failed: ${await registerRes.clone().text()}`);
    const registered = (await registerRes.json()) as { token: string; user: { email: string; role: string } };
    assert.ok(registered.token, 'register must return a session token');
    assert.equal(registered.user.email, 'ananya@example.com');

    // Duplicate registration is rejected.
    const duplicateRes = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ananya@example.com', password: 'ResourceIQ#2026' }),
    });
    assert.equal(duplicateRes.status, 409);

    // The issued token authenticates API calls (this previously returned 401).
    const meRes = await fetch(`${base}/api/me`, {
      headers: { Authorization: `Bearer ${registered.token}` },
    });
    assert.equal(meRes.status, 200, `GET /api/me failed: ${await meRes.clone().text()}`);
    const me = (await meRes.json()) as { user: { email: string } };
    assert.equal(me.user.email, 'ananya@example.com');

    // Protected workspace data loads with the session.
    const dashRes = await fetch(`${base}/api/dashboard`, {
      headers: { Authorization: `Bearer ${registered.token}` },
    });
    assert.equal(dashRes.status, 200, `GET /api/dashboard failed: ${await dashRes.clone().text()}`);

    // Wrong password fails; right password succeeds (sign-in after sign-out).
    const badLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ananya@example.com', password: 'wrong-password' }),
    });
    assert.equal(badLogin.status, 401);

    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ananya@example.com', password: 'ResourceIQ#2026' }),
    });
    assert.equal(loginRes.status, 200, `login failed: ${await loginRes.clone().text()}`);
    const loggedIn = (await loginRes.json()) as { token: string };
    assert.ok(loggedIn.token);

    // Forged or missing tokens are rejected.
    const noToken = await fetch(`${base}/api/me`);
    assert.equal(noToken.status, 401);
    const forged = await fetch(`${base}/api/me`, {
      headers: { Authorization: `Bearer ${registered.token.slice(0, -4)}AAAA` },
    });
    assert.equal(forged.status, 401);
  } finally {
    server.kill('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (server.exitCode === null) server.kill('SIGKILL');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
