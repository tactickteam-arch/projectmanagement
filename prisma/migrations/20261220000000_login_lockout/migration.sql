-- Sign-in lockout (20 Dec 2026): wrong passwords and wrong e-mail codes in a row; the 5th locks the
-- account for 15 minutes. Additive only: existing rows get 0 and no lock.
ALTER TABLE "users" ADD COLUMN "failed_logins" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN "locked_until" TIMESTAMPTZ(6);
