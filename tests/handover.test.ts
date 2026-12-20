import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { afterFailure, isLocked, LOCK_AFTER, LOCK_MINUTES, lockedMessage, minutesLeft } from "../src/lib/auth/lockout";
import { can } from "../src/lib/auth/permissions";
import { MODULE_DEFINITIONS } from "../src/modules";
import { SENSITIVE_FILE_TAGS } from "../src/lib/teams";

// Go-live hardening, 20 Dec 2026 (maintenance findings F3, F4, F5).

const now = new Date("2026-12-20T10:00:00Z");
const min = (n: number) => new Date(now.getTime() + n * 60_000);

describe("sign-in lockout (F3, F4)", () => {
  it("the first 4 wrong tries only count", () => {
    let s = { failedLogins: 0, lockedUntil: null as Date | null };
    for (let i = 1; i < LOCK_AFTER; i++) {
      s = afterFailure(s.failedLogins, now);
      assert.equal(s.failedLogins, i);
      assert.equal(s.lockedUntil, null);
    }
  });

  it("the 5th wrong try locks the account for 15 minutes and restarts the count", () => {
    const s = afterFailure(LOCK_AFTER - 1, now);
    assert.equal(s.failedLogins, 0);
    assert.equal(s.lockedUntil?.getTime(), min(LOCK_MINUTES).getTime());
    assert.equal(isLocked(s, now), true);
    assert.equal(isLocked(s, min(LOCK_MINUTES + 1)), false, "the lock ends by itself");
  });

  it("caps guessing at 5 tries per 15 minutes, about 480 a day instead of 7,200", () => {
    assert.equal((24 * 60) / LOCK_MINUTES * LOCK_AFTER, 480);
  });

  it("tells the person how long the lock lasts, in whole minutes", () => {
    assert.equal(minutesLeft({ lockedUntil: min(14.2) }, now), 15);
    assert.equal(minutesLeft({ lockedUntil: new Date(now.getTime() + 5_000) }, now), 1);
    assert.equal(minutesLeft({ lockedUntil: null }, now), 0);
    assert.match(lockedMessage({ lockedUntil: min(1) }, now), /locked for 1 more minute\. HQ can also unlock it/);
    assert.match(lockedMessage({ lockedUntil: min(15) }, now), /15 more minutes/);
  });
});

describe("MOU files are KYC (F5)", () => {
  const store = { ownerId: "owner-1", state: "KA" };
  const mou = { tag: "signed_mou", uploadedById: "legal-uploader" };
  const photo = { tag: "photo_before", uploadedById: "legal-uploader" };
  const member = (id: string, teams: string[]) => ({ id, role: "TEAM_MEMBER" as const, regionStates: [] as string[], teams });

  it("covers both MOU file fields of the flow", () => {
    const tags = MODULE_DEFINITIONS.flatMap((d) => d.fields.flatMap((f) => (f.attachmentTag && /mou/i.test(f.key) ? [f.attachmentTag] : [])));
    assert.deepEqual([...tags].sort(), [...SENSITIVE_FILE_TAGS].sort());
  });

  it("Accounts and Legal can open an MOU file", () => {
    assert.equal(can.viewFile(member("a", ["ACCOUNTS"]), store, mou), true);
    assert.equal(can.viewFile(member("l", ["LEGAL"]), store, mou), true);
  });

  it("the person who uploaded it can open it", () => {
    assert.equal(can.viewFile(member("legal-uploader", ["STATE_ADMIN"]), store, mou), true);
  });

  it("other teams, HQ and the store owner see that it exists, not the file", () => {
    assert.equal(can.viewFile(member("m", ["MARKETING"]), store, mou), false);
    assert.equal(can.viewFile({ id: "hq", role: "SUPER_ADMIN" as const, regionStates: [] }, store, mou), false);
    assert.equal(can.viewFile({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [] }, store, mou), false);
  });

  it("every other file stays open to everyone who can see the store", () => {
    assert.equal(can.viewFile(member("m", ["MARKETING"]), store, photo), true);
    assert.equal(can.viewFile({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [] }, store, photo), true);
    assert.equal(can.viewFile({ id: "x", role: "STORE_OWNER" as const, regionStates: [] }, store, photo), false, "not someone else's store");
  });
});
