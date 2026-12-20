import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Sign-in lockout (maintenance findings F3 and F4, live 20 Dec 2026). Wrong passwords and wrong
 * e-mail codes count together, per account. The 5th in a row locks the account for 15 minutes,
 * so guessing is capped at 5 tries per 15 minutes however many new codes are asked for.
 * A correct sign-in resets the count.
 */
export const LOCK_AFTER = 5;
export const LOCK_MINUTES = 15;

type LockState = { lockedUntil: Date | null };

export function isLocked(user: LockState, now = new Date()): boolean {
  return user.lockedUntil !== null && user.lockedUntil.getTime() > now.getTime();
}

/** Whole minutes until the lock ends (at least 1 while locked). */
export function minutesLeft(user: LockState, now = new Date()): number {
  if (!isLocked(user, now)) return 0;
  return Math.max(1, Math.ceil(((user.lockedUntil as Date).getTime() - now.getTime()) / 60_000));
}

export function lockedMessage(user: LockState, now = new Date()): string {
  const n = minutesLeft(user, now);
  return `Too many wrong tries. This account is locked for ${n} more minute${n === 1 ? "" : "s"}. HQ can also unlock it by setting a new password.`;
}

/** The count and lock after one more wrong try (the same rule as the SQL in recordFailedLogin). */
export function afterFailure(failedLogins: number, now = new Date()): { failedLogins: number; lockedUntil: Date | null } {
  const n = failedLogins + 1;
  return n >= LOCK_AFTER ? { failedLogins: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) } : { failedLogins: n, lockedUntil: null };
}

type Db = Pick<PrismaClient, "$executeRaw" | "user">;

/** Counts one wrong try in a single statement, so parallel guesses cannot slip past the limit. */
export async function recordFailedLogin(db: Db, userId: string): Promise<void> {
  await db.$executeRaw`
    UPDATE users SET
      failed_logins = CASE WHEN failed_logins + 1 >= ${LOCK_AFTER} THEN 0 ELSE failed_logins + 1 END,
      locked_until = CASE WHEN failed_logins + 1 >= ${LOCK_AFTER} THEN now() + make_interval(mins => ${LOCK_MINUTES}::int) ELSE locked_until END
    WHERE id = ${userId}::uuid`;
}

/** After a correct sign-in, or when HQ sets a new password. */
export async function clearFailedLogins(db: Db, userId: string): Promise<void> {
  await db.user.updateMany({ where: { id: userId, OR: [{ failedLogins: { gt: 0 } }, { lockedUntil: { not: null } }] }, data: { failedLogins: 0, lockedUntil: null } });
}
