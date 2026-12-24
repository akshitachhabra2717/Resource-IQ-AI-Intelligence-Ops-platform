import type { Request, Response, NextFunction } from 'express';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, users, type UserRole } from '../db/schema.ts';
import {
  getFirebaseProjectId,
  parseJwt,
  verifyFirebaseIdToken,
  type FirebaseTokenClaims,
} from '../lib/firebase-token.ts';
import {
  WORKSPACE_SESSION_ISSUER,
  verifyWorkspaceSession,
  type WorkspaceSessionClaims,
} from '../lib/workspace-auth.ts';
import { getSessionSecret } from '../lib/session-secret.ts';

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  department: string;
  avatarUrl: string | null;
}

export interface AuthRequest extends Request {
  firebaseUser?: FirebaseTokenClaims;
  appUser?: AppUser;
}

export const DEFAULT_ADMIN_EMAIL = (
  process.env['RESOURCEIQ_ADMIN_EMAIL'] || 'akshitachhabra2717@gmail.com'
).toLowerCase();

export function toAppUser(row: typeof users.$inferSelect): AppUser {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    name: row.name,
    role: row.role as UserRole,
    department: row.department,
    avatarUrl: row.avatarUrl,
  };
}

export async function syncAppUser(decoded: FirebaseTokenClaims): Promise<AppUser> {
  try {
    const email = (decoded.email ?? '').toLowerCase();
    const displayName = decoded.name || email.split('@')[0] || 'Enterprise User';
    const picture = decoded.picture ?? null;

    const existing = await db
      .select()
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    if (existing.length > 0) {
      const current = existing[0];
      const shouldPromote =
        email === DEFAULT_ADMIN_EMAIL && current.role !== 'admin';
      const [updated] = await db
        .update(users)
        .set({
          email: email || current.email,
          name: displayName || current.name,
          avatarUrl: picture ?? current.avatarUrl,
          role: shouldPromote ? 'admin' : current.role,
        })
        .where(eq(users.id, current.id))
        .returning();

      return toAppUser(updated);
    }

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users);

    const isBootstrapAdmin = email === DEFAULT_ADMIN_EMAIL || count === 0;
    const assignedRole: UserRole = isBootstrapAdmin ? 'admin' : 'employee';
    const assignedDepartment = isBootstrapAdmin ? 'Management' : 'IT';

    const [created] = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email: email || `${decoded.uid}@resourceiq.local`,
        name: displayName,
        role: assignedRole,
        department: assignedDepartment,
        avatarUrl: picture,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: email || `${decoded.uid}@resourceiq.local`, name: displayName },
      })
      .returning();

    await db.insert(auditLogs).values({
      actorName: created.name,
      actorEmail: created.email,
      actorRole: created.role,
      action: 'user.provisioned',
      entityType: 'auth',
      entityId: String(created.id),
      details: `Provisioned workspace account (${created.role}, ${created.department}) via Firebase Auth.`,
    });

    return toAppUser(created);
  } catch (error) {
    console.error('Database user sync failed:', error);
    throw new Error('Authentication profile sync failed.', { cause: error });
  }
}

/** Resolve the workspace user for a signed workspace session token. */
export async function getWorkspaceUser(claims: WorkspaceSessionClaims): Promise<AppUser> {
  const rows = await db.select().from(users).where(eq(users.uid, claims.uid)).limit(1);
  if (rows.length === 0) {
    throw new Error('Workspace account no longer exists.');
  }
  return toAppUser(rows[0]);
}

/**
 * Verifies a bearer token issued either by Firebase Auth (Google sign-in) or by
 * the workspace email/password sign-in, and returns the backing workspace user.
 */
export async function authenticateToken(token: string): Promise<AppUser> {
  const parsed = parseJwt(token);
  if (!parsed) {
    throw new Error('Malformed bearer token.');
  }

  const issuer = typeof parsed.payload['iss'] === 'string' ? parsed.payload['iss'] : '';

  if (issuer === WORKSPACE_SESSION_ISSUER) {
    const secret = await getSessionSecret();
    const claims = verifyWorkspaceSession(token, secret);
    return getWorkspaceUser(claims);
  }

  if (issuer === `https://securetoken.google.com/${getFirebaseProjectId()}`) {
    const decoded = await verifyFirebaseIdToken(token, { projectId: getFirebaseProjectId() });
    return syncAppUser(decoded);
  }

  throw new Error('Unrecognized token issuer.');
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty bearer token.' });
    return;
  }

  try {
    req.appUser = await authenticateToken(token);
    next();
  } catch (error) {
    console.error('Token verification failed:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token.' });
  }
};

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.appUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!allowedRoles.includes(req.appUser.role)) {
      res.status(403).json({
        error: `Forbidden: Requires one of roles [${allowedRoles.join(', ')}].`,
      });
      return;
    }
    next();
  };
}
