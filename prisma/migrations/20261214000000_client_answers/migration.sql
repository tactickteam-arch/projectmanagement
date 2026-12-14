-- Client answers of 14 Dec 2026 (Store Launch Tracker - Questions for Sangeetha):
--  1. Floors up to the 5th floor (Third, Fourth, Fifth).
--  2. Every snag has one named responsible person (snags.assignee_id).
--  3. WhatsApp alerts: when a WhatsApp copy of an alert was sent (notifications.whatsapped_at).
-- Additive only: no column is dropped and existing values are kept. No new table, so no Data API grants.

-- 1. Floors. The new enum values are not used in this migration (Postgres allows ADD VALUE in a
-- transaction only if the value is not used before commit).
ALTER TYPE "Floor" ADD VALUE IF NOT EXISTS 'THIRD' BEFORE 'OTHER';
ALTER TYPE "Floor" ADD VALUE IF NOT EXISTS 'FOURTH' BEFORE 'OTHER';
ALTER TYPE "Floor" ADD VALUE IF NOT EXISTS 'FIFTH' BEFORE 'OTHER';

-- 2. Responsible person for a snag
ALTER TABLE "snags" ADD COLUMN "assignee_id" UUID;

CREATE INDEX "snags_assignee_id_idx" ON "snags"("assignee_id");

ALTER TABLE "snags" ADD CONSTRAINT "snags_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. WhatsApp copies of alerts. Alerts created before WhatsApp is switched on are never sent late.
ALTER TABLE "notifications" ADD COLUMN "whatsapped_at" TIMESTAMPTZ(6);

UPDATE "notifications" SET "whatsapped_at" = now() WHERE "whatsapped_at" IS NULL;

CREATE INDEX "notifications_whatsapped_at_created_at_idx" ON "notifications"("whatsapped_at", "created_at");
