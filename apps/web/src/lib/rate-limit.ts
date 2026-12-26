import { createHash } from 'node:crypto';
import { db } from './db';

/**
 * Attempt limiting for sign-in and code emails.
 *
 * In-memory counters do not work here: on Vercel each instance has its own
 * memory, so the count has to live in Postgres. Attempts are stored as rows in
 * EmailVerificationCode, which already has the shape needed (an indexed key and
 * an expiry), so shipping this needs no migration. The key is `limit:<sha256>` and contains no "@", so
 * it can never be mistaken for the address of a real code.
 */

const WINDOW_MS = 15 * 60 * 1000;

type Limit = { key: string; max: number };

function storageKey(key: string) {
  return `limit:${createHash('sha256').update(key).digest('hex')}`;
}

/** Best available client address. Vercel sets x-forwarded-for itself. */
export function clientIp(headers: Headers): string {
  return (
    headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'unknown'
  );
}

/**
 * Three limits, because one is not enough. The tight one is per address *and*
 * network, so a stranger guessing passwords cannot lock the owner out from
 * elsewhere. The wider two catch guessing spread over many networks or many
 * accounts, and are loose enough for riders sharing one mobile-carrier IP.
 */
export function loginLimits(email: string, ip: string): Limit[] {
  return [
    { key: `login:${email}:${ip}`, max: 10 },
    { key: `login:${email}`, max: 50 },
    { key: `login-ip:${ip}`, max: 100 },
  ];
}

export function codeEmailLimits(email: string, ip: string): Limit[] {
  return [
    { key: `code:${email}`, max: 5 },
    { key: `code-ip:${ip}`, max: 30 },
  ];
}

/**
 * Records an attempt and reports whether it is allowed.
 *
 * The attempt is written before it is counted, so a burst of simultaneous
 * requests cannot all slip through on the same stale count. A refused attempt
 * is removed again, which means the wait is always measured from the attempts
 * that used up the allowance and does not grow while someone keeps trying.
 *
 * If the limiter itself breaks, sign-in stays available: a bug here must not
 * lock every rider out at 5 AM.
 */
export async function takeAttempt(limits: Limit[]): Promise<boolean> {
  try {
    const now = Date.now();
    // Nothing else clears these out, and only the last window matters.
    await db.emailVerificationCode.deleteMany({
      where: { email: { startsWith: 'limit:' }, expiresAt: { lt: new Date(now) } },
    });
    const rows = await Promise.all(
      limits.map((limit) =>
        db.emailVerificationCode.create({
          data: {
            email: storageKey(limit.key),
            codeHash: '-',
            expiresAt: new Date(now + WINDOW_MS),
          },
          select: { id: true },
        }),
      ),
    );
    const counts = await Promise.all(
      limits.map((limit) =>
        db.emailVerificationCode.count({
          where: {
            email: storageKey(limit.key),
            consumedAt: null,
            expiresAt: { gt: new Date(now) },
          },
        }),
      ),
    );
    const allowed = counts.every((count, i) => count <= limits[i].max);
    if (!allowed) {
      await db.emailVerificationCode.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    }
    return allowed;
  } catch (error) {
    console.error('[rate-limit] could not record attempt:', error);
    return true;
  }
}

/** Forgets earlier failures for an address after a successful sign-in. */
export async function clearLoginAttempts(email: string, ip: string): Promise<void> {
  try {
    await db.emailVerificationCode.deleteMany({
      where: {
        email: { in: [storageKey(`login:${email}:${ip}`), storageKey(`login:${email}`)] },
      },
    });
    // The network limit is shared with other people, so take back only this one
    // attempt. Otherwise ordinary sign-ins would use up everyone's allowance.
    const own = await db.emailVerificationCode.findFirst({
      where: { email: storageKey(`login-ip:${ip}`) },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (own) await db.emailVerificationCode.deleteMany({ where: { id: own.id } });
  } catch (error) {
    console.error('[rate-limit] could not clear attempts:', error);
  }
}

export const TOO_MANY_LOGINS =
  'Too many failed sign-in attempts. Wait 15 minutes and try again, or reset your password.';
