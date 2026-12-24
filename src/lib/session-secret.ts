import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { appSettings } from '../db/schema.ts';

const SETTING_KEY = 'workspace_session_secret';
let cachedSecret: string | null = null;

/**
 * Secret used to sign workspace session tokens. Prefers RESOURCEIQ_SESSION_SECRET
 * when configured, otherwise generates one and stores it in the database so
 * sessions survive server restarts.
 */
export async function getSessionSecret(): Promise<string> {
  const fromEnv = (process.env['RESOURCEIQ_SESSION_SECRET'] ?? '').trim();
  if (fromEnv) {
    return fromEnv;
  }
  if (cachedSecret) {
    return cachedSecret;
  }

  const existing = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, SETTING_KEY))
    .limit(1);
  if (existing.length > 0) {
    cachedSecret = existing[0].value;
    return cachedSecret;
  }

  const generated = randomBytes(32).toString('hex');
  await db.insert(appSettings).values({ key: SETTING_KEY, value: generated }).onConflictDoNothing();
  const stored = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, SETTING_KEY))
    .limit(1);
  cachedSecret = stored[0]?.value ?? generated;
  return cachedSecret;
}
