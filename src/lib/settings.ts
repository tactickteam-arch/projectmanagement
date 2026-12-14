import "server-only";
import { prisma } from "@/lib/db";
import { DEFAULT_TARGET_LAUNCH_OFFSET_DAYS } from "@/lib/scheduling";

/** Configurable settings stored in app_settings (HQ → Settings). */
export const SETTING_KEYS = {
  targetLaunchOffsetDays: "target_launch_offset_days",
  lastOverdueCheck: "last_overdue_check",
  lastRagWeek: "last_rag_week",
} as const;

/** Pass the transaction client when called inside a transaction, so the read uses the same connection. */
export async function getTargetLaunchOffsetDays(db: Pick<typeof prisma, "appSetting"> = prisma): Promise<number> {
  const row = await db.appSetting.findUnique({ where: { key: SETTING_KEYS.targetLaunchOffsetDays } });
  return typeof row?.value === "number" ? row.value : DEFAULT_TARGET_LAUNCH_OFFSET_DAYS;
}

export async function setSetting(key: string, value: string | number | boolean): Promise<void> {
  await prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/**
 * Sets a text setting unless it already has that value, in one statement: true only for the one
 * caller that changed it, even when several requests try at the same moment (daily / weekly runs).
 */
export async function claimSetting(key: string, value: string): Promise<boolean> {
  const changed = await prisma.$executeRaw`
    INSERT INTO app_settings (key, value, updated_at) VALUES (${key}, to_jsonb(${value}::text), now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
    WHERE app_settings.value IS DISTINCT FROM EXCLUDED.value`;
  return changed > 0;
}

export async function getSetting(key: string): Promise<unknown> {
  return (await prisma.appSetting.findUnique({ where: { key } }))?.value ?? null;
}
