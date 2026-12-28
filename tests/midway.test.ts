import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { can } from "../src/lib/auth/permissions";
import { midwayProblems, withNeeds, withoutDependents } from "../src/lib/midway";
import { midwaySteps } from "../src/lib/midway-steps";
import { computeTat, daysLate, isBeforeTracker, joinedTrackerOn, stepTat, tatDays, tatLabel } from "../src/lib/tat";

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
  it("the first problem is the headline: an unknown step is not hidden behind a later one", () => {
    const e = midwayProblems({ done: [{ moduleType: "NOPE", completedOn: null }, { moduleType: "KEY_HANDOVER", completedOn: "2026-11-20" }], expectedKeyDate: null }, steps, today);
    assert.match(e._, /NOPE cannot be marked done/);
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

describe("TAT in a store added part-way counts from the day it joined (24 Dec 2026)", () => {
  const joined = "2026-12-24";
  const token = "2026-09-01"; // paid long before the store joined the tracker
  const day = "2027-01-05";
  it("the join day is read from the steps marked done before the tracker, as an India date", () => {
    const marker = (at: string) => ({ details: { beforeTracker: { by: "HQ Admin", at, completedOn: "2026-09-01" } } });
    assert.equal(joinedTrackerOn([{ details: {} }, marker("2026-12-23T20:00:00.000Z")]), "2026-12-24", "01:30 IST on 24 Dec");
    assert.equal(joinedTrackerOn([{ details: {} }, { details: null }]), null, "a store tracked from step 1");
  });
  it("a step after the token advance counts from the join day, not the old token payment", () => {
    const r = stepTat({ moduleType: "HR", status: "IN_PROGRESS", actualStart: "2026-12-28", actualEnd: null }, token, day, joined);
    assert.deepEqual([r.start, r.fromJoin, r.fromToken], [joined, true, false]);
    assert.equal(tatLabel(r.tat), "12 days so far");
  });
  it("a store tracked from step 1 keeps the token payment rule", () => {
    const r = stepTat({ moduleType: "HR", status: "IN_PROGRESS", actualStart: "2026-12-28", actualEnd: null }, token, day);
    assert.deepEqual([r.start, r.fromJoin, r.fromToken], [token, false, true]);
  });
  it("a start date entered before the join day is counted from the join day", () => {
    const r = stepTat({ moduleType: "LANDLORD_CHECK", status: "COMPLETED", actualStart: "2026-12-01", actualEnd: "2026-12-30" }, null, day, joined);
    assert.deepEqual([r.start, r.fromJoin, r.tat.kind, tatDays(r.tat)], [joined, true, "completed", 6]);
  });
  it("a step started after the join day keeps its own start", () => {
    const r = stepTat({ moduleType: "LANDLORD_CHECK", status: "IN_PROGRESS", actualStart: "2026-12-28", actualEnd: null }, null, day, joined);
    assert.deepEqual([r.start, r.fromJoin, tatDays(r.tat)], ["2026-12-28", false, 8]);
  });
  it("a started step with no start date counts from the join day", () => {
    const r = stepTat({ moduleType: "LANDLORD_CHECK", status: "IN_PROGRESS", actualStart: null, actualEnd: null }, null, day, joined);
    assert.deepEqual([r.start, r.fromJoin, tatDays(r.tat)], [joined, true, 12]);
  });
  it("a step finished before the join day counts as done before the tracker", () => {
    const r = stepTat({ moduleType: "HR", status: "COMPLETED", actualStart: null, actualEnd: "2026-12-10" }, token, day, joined);
    assert.equal(r.tat.kind, "before_tracker");
    assert.equal(daysLate(r.tat, "2026-11-30", day), null, "no days late for time before the tracker");
  });
  it("steps not started stay Not Started", () => {
    const r = stepTat({ moduleType: "HR", status: "NOT_STARTED", actualStart: null, actualEnd: null }, token, day, joined);
    assert.deepEqual([r.tat.kind, r.fromJoin], ["not_started", false]);
  });
});
