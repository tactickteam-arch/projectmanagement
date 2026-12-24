import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { can } from "../src/lib/auth/permissions";
import { midwayProblems, withNeeds, withoutDependents } from "../src/lib/midway";
import { midwaySteps } from "../src/lib/midway-steps";
import { computeTat, daysLate, isBeforeTracker, stepTat, tatDays, tatLabel } from "../src/lib/tat";

// 23 Dec 2026 meeting: Sangeetha's running stores join the tracker at their current stage.

const steps = midwaySteps();
const today = "2026-12-23";
const upToKeys = [
  { moduleType: "LOCATION_FILING", completedOn: "2026-09-01" },
  { moduleType: "LANDLORD_CHECK", completedOn: null },
  { moduleType: "TOKEN_ADVANCE", completedOn: "2026-10-01" },
  { moduleType: "KEY_HANDOVER", completedOn: "2026-11-20" },
];

describe("adding a store part-way: which steps go together", () => {
  it("ticking a step also ticks every step it needs", () => {
    assert.deepEqual([...withNeeds(["KEY_HANDOVER"], steps)].sort(), ["KEY_HANDOVER", "LANDLORD_CHECK", "LOCATION_FILING", "TOKEN_ADVANCE"]);
  });
  it("a department track that completes after on-site work needs that work too", () => {
    const s = withNeeds(["MARKETING"], steps);
    for (const t of ["KEY_HANDOVER", "SIGN_BOARD", "SITE_BRANDING", "SITE_AC", "SITE_FURNITURE"]) assert.ok(s.has(t), t);
  });
  it("unticking a step also unticks every step that needs it", () => {
    const s = withoutDependents(withNeeds(["MARKETING", "HR"], steps), "KEY_HANDOVER", steps);
    for (const t of ["KEY_HANDOVER", "MARKETING", "HR", "SITE_FURNITURE"]) assert.ok(!s.has(t), t);
    for (const t of ["LOCATION_FILING", "TOKEN_ADVANCE", "SIGN_BOARD"]) assert.ok(s.has(t), t);
  });
});

describe("adding a store part-way: rules", () => {
  it("a store up to its keys, with the required dates, is accepted", () => {
    assert.deepEqual(midwayProblems({ done: upToKeys, expectedKeyDate: null }, steps, today), {});
  });
  it("a step cannot be ticked without what it needs", () => {
    const e = midwayProblems({ done: [{ moduleType: "KEY_HANDOVER", completedOn: "2026-11-20" }], expectedKeyDate: null }, steps, today);
    assert.match(e._, /cannot be done before/);
  });
  it("the soft launch and unknown steps cannot be ticked", () => {
    assert.match(midwayProblems({ done: [{ moduleType: "SOFT_LAUNCH", completedOn: null }], expectedKeyDate: null }, steps, today)._, /cannot be marked done/);
    assert.match(midwayProblems({ done: [{ moduleType: "NOPE", completedOn: null }], expectedKeyDate: null }, steps, today)._, /cannot be marked done/);
  });
  it("the token payment, keys, sign board and materials dates are required", () => {
    const e = midwayProblems({ done: upToKeys.map((d) => ({ ...d, completedOn: null })), expectedKeyDate: null }, steps, today);
    assert.ok(e["date.TOKEN_ADVANCE"] && e["date.KEY_HANDOVER"]);
    assert.equal(e["date.LOCATION_FILING"], undefined, "other dates are optional");
  });
  it("dates cannot be in the future, and the keys cannot come before the token payment", () => {
    const future = midwayProblems({ done: upToKeys.map((d) => (d.moduleType === "KEY_HANDOVER" ? { ...d, completedOn: "2026-12-24" } : d)), expectedKeyDate: null }, steps, today);
    assert.match(future["date.KEY_HANDOVER"], /future/);
    const early = midwayProblems({ done: upToKeys.map((d) => (d.moduleType === "KEY_HANDOVER" ? { ...d, completedOn: "2026-09-15" } : d)), expectedKeyDate: null }, steps, today);
    assert.match(early["date.KEY_HANDOVER"], /before the token advance/);
  });
  it("no expected key date once the keys are received", () => {
    assert.ok(midwayProblems({ done: upToKeys, expectedKeyDate: "2027-01-10" }, steps, today).expectedKeyDate);
  });
  it("only HQ can add a store part-way", () => {
    assert.equal(can.addStorePartWay({ role: "SUPER_ADMIN", teams: [] } as never), true);
    assert.equal(can.addStorePartWay({ role: "TEAM_MEMBER", teams: ["STORE_CREATOR"] } as never), false);
    assert.equal(can.addStorePartWay({ role: "REGIONAL_MANAGER", teams: ["STORE_CREATOR"] } as never), false);
  });
});

describe("TAT of a step done before the tracker", () => {
  const details = { beforeTracker: { by: "HQ Admin", at: "2026-12-23T10:00:00.000Z", completedOn: "2026-10-01" } };
  const base = { status: "COMPLETED" as const, actualStart: null, actualEnd: "2026-10-01", completedAt: "2026-10-01T06:30:00.000Z" };
  it("is shown as done before the tracker, with no TAT and no days late", () => {
    assert.equal(isBeforeTracker(details), true);
    const t = computeTat({ ...base, beforeTracker: true }, today);
    assert.equal(t.kind, "before_tracker");
    assert.equal(tatLabel(t), "Done before the tracker");
    assert.equal(tatDays(t), null);
    assert.equal(daysLate(t, "2026-09-20", today), null);
  });
  it("does not count from the token payment", () => {
    const r = stepTat({ ...base, moduleType: "HR", beforeTracker: true }, "2026-09-01", today);
    assert.equal(r.tat.kind, "before_tracker");
    assert.equal(r.fromToken, false);
  });
  it("a step reopened and done again in the tracker gets a normal TAT", () => {
    const t = computeTat({ ...base, actualStart: "2026-12-01", actualEnd: "2026-12-05", beforeTracker: true }, today);
    assert.equal(t.kind, "completed");
  });
  it("steps not marked are unaffected", () => {
    assert.equal(isBeforeTracker({}), false);
    assert.equal(isBeforeTracker(null), false);
  });
});
