import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { auditLogs, users, type UserRole } from '../db/schema.ts';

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
  firebaseUser?: DecodedIdToken;
  appUser?: AppUser;
}

const DEFAULT_ADMIN_EMAIL = (
  process.env['RESOURCEIQ_ADMIN_EMAIL'] || 'akshitachhabra2717@gmail.com'
).toLowerCase();

export async function syncAppUser(decoded: DecodedIdToken): Promise<AppUser> {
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

      return {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        name: updated.name,
        role: updated.role as UserRole,
        department: updated.department,
        avatarUrl: updated.avatarUrl,
      };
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

    return {
      id: created.id,
      uid: created.uid,
      email: created.email,
      name: created.name,
      role: created.role as UserRole,
      department: created.department,
      avatarUrl: created.avatarUrl,
    };
  } catch (error) {
    console.error('Database user sync failed:', error);
    throw new Error('Authentication profile sync failed.', { cause: error });
  }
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
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.appUser = await syncAppUser(decoded);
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
