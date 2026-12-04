-- Changes asked for after the 1 Dec 2026 demo:
--  1. A responsible person for every step of every store (store_modules.assignee_id).
--  2. A store can be on several floors (Ground, First, Second, Other) with a description for "Other".
-- Additive only: no column is dropped and existing values are kept. No new table, so no Data API grants.

-- 1. Responsible person
ALTER TABLE "store_modules" ADD COLUMN "assignee_id" UUID;

CREATE INDEX "store_modules_assignee_id_idx" ON "store_modules"("assignee_id");

ALTER TABLE "store_modules" ADD CONSTRAINT "store_modules_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2. Floors. The new enum value is not used in this migration (Postgres allows ADD VALUE in a
-- transaction only if the value is not used before commit).
ALTER TYPE "Floor" ADD VALUE IF NOT EXISTS 'SECOND' BEFORE 'OTHER';

ALTER TABLE "stores" ADD COLUMN "floors" "Floor"[] DEFAULT ARRAY[]::"Floor"[],
ADD COLUMN "floor_other" TEXT;

-- Existing stores keep their single floor as a one-item list.
UPDATE "stores" SET "floors" = ARRAY["floor"] WHERE "floor" IS NOT NULL AND cardinality("floors") = 0;
