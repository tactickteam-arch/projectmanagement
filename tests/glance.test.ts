import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseDateOnly } from "../src/lib/dates";
import { stepGlance, storeGlance, type GlanceStepInput } from "../src/lib/glance";
import type { PendingFrom } from "../src/lib/responsibility";
import { stepRag, stepRagDetail } from "../src/lib/status";
import { MODULE_DEFINITIONS } from "../src/modules";

const today = parseDateOnly("2026-12-14");
const d = (s: string) => parseDateOnly(s);
const PAID = { payment: { paidAmount: 1, paidOn: "2026-11-01", paymentMode: "NEFT", utr: "X" } };
const work = (name: string, note = "in progress"): PendingFrom => ({ stage: "work", names: [name], ids: ["u1"], team: "Legal and Tax team", teamKeys: ["LEGAL", "TAX"], note, viaStep: null, since: null, text: name });

/** All 21 steps not started, planned far ahead (green), nothing waiting. */
function flow(): GlanceStepInput[] {
  return MODULE_DEFINITIONS.map((m) => ({
    moduleType: m.moduleType,
    code: m.code,
    displayName: m.displayName,
    status: "NOT_STARTED",
    approvalStatus: "PENDING",
    details: {},
    plannedStart: d("2027-01-10"),
    plannedEnd: d("2027-01-20"),
    waiting: false,
    pendingFrom: null,
  }));
}
const set = (steps: GlanceStepInput[], type: string, patch: Partial<GlanceStepInput>) => steps.map((s) => (s.moduleType === type ? { ...s, ...patch } : s));
const done = (steps: GlanceStepInput[], ...types: string[]) =>
  types.reduce((acc, t) => set(acc, t, { status: "COMPLETED", approvalStatus: "APPROVED", details: t === "TOKEN_ADVANCE" ? PAID : {} }), steps);
const store = { overallStatus: null, actualLaunchDate: null, targetLaunchDate: "2027-01-26" };

describe("stepRagDetail (the weekly RAG, with its reason)", () => {
  const base = flow()[0];
  const cases: [Partial<GlanceStepInput>, boolean, string, string | null][] = [
    [{ status: "COMPLETED", approvalStatus: "APPROVED" }, false, "done", "G"],
    [{ status: "BLOCKED" }, false, "blocked", "R"],
    [{ status: "IN_PROGRESS", plannedEnd: d("2026-12-11") }, false, "late", "R"],
    [{ status: "NOT_STARTED", plannedEnd: d("2026-12-11") }, true, "late-waiting", "A"],
    [{ status: "COMPLETED", approvalStatus: "PENDING" }, false, "awaiting", "A"],
    [{ status: "IN_PROGRESS", plannedEnd: d("2026-12-16") }, false, "due-soon", "A"],
    [{ status: "NOT_STARTED", plannedStart: d("2026-12-01"), plannedEnd: d("2026-12-30") }, false, "late-start", "A"],
    [{ status: "NOT_STARTED" }, true, "not-reached", null],
    [{ status: "IN_PROGRESS" }, false, "on-track", "G"],
  ];
  for (const [patch, waiting, reason, rag] of cases) {
    it(`${reason} → ${rag ?? "no colour"}, and stepRag gives the same colour`, () => {
      const s = { ...base, ...patch };
      assert.deepEqual(stepRagDetail(s, waiting, today), { rag, reason });
      assert.equal(stepRag(s, waiting, today), rag);
    });
  }
  it("says it in plain words", () => {
    assert.equal(stepGlance({ ...base, status: "IN_PROGRESS", plannedEnd: d("2026-12-11") }, today).text, "late 3 days");
    assert.equal(stepGlance({ ...base, status: "IN_PROGRESS", plannedEnd: d("2026-12-13") }, today).text, "late 1 day");
    assert.equal(stepGlance({ ...base, status: "IN_PROGRESS", plannedEnd: d("2026-12-16") }, today).text, "due in 2 days");
    assert.equal(stepGlance({ ...base, status: "IN_PROGRESS", plannedEnd: d("2026-12-15") }, today).text, "due tomorrow");
    assert.equal(stepGlance({ ...base, status: "IN_PROGRESS", plannedEnd: d("2026-12-14") }, today).text, "due today");
    assert.equal(stepGlance({ ...base, status: "COMPLETED", approvalStatus: "PENDING" }, today).text, "waiting for approval");
    assert.equal(stepGlance({ ...base, status: "BLOCKED", plannedEnd: d("2026-12-12") }, today).text, "blocked, late 2 days");
  });
});

describe("storeGlance (one look at a store)", () => {
  it("Red: the most overdue step is the current step; who it waits on and what for", () => {
    let s = done(flow(), "LOCATION_FILING", "LANDLORD_CHECK", "TOKEN_ADVANCE");
    s = set(s, "LEGAL_STATUTORY", { status: "IN_PROGRESS", plannedEnd: d("2026-12-11"), pendingFrom: work("Legal (demo)") });
    s = set(s, "SIGN_BOARD", { status: "IN_PROGRESS", plannedEnd: d("2026-12-13") });
    const g = storeGlance(store, s, today);
    assert.equal(g.state, "RED");
    assert.equal(g.stateText, "late 3 days");
    assert.equal(g.current?.moduleType, "LEGAL_STATUTORY");
    assert.equal(g.waitingOn, "Legal (demo)");
    assert.equal(g.waitingNote, "in progress");
    assert.equal(g.otherLate, 1);
    assert.equal(g.doneCount, 3);
    assert.equal(g.next?.moduleType, "INTERIORS_QUOTE");
  });

  it("Amber: waiting for Boss + CEO approval", () => {
    const pf: PendingFrom = { stage: "approval", names: ["Leadership (demo)"], ids: ["u2"], team: "Boss + CEO", teamKeys: ["LEADERSHIP"], note: "approval", viaStep: null, since: null, text: "" };
    const s = set(flow(), "LOCATION_FILING", { status: "COMPLETED", approvalStatus: "PENDING", pendingFrom: pf });
    const g = storeGlance(store, s, today);
    assert.equal(g.state, "AMBER");
    assert.equal(g.stateText, "waiting for approval");
    assert.equal(g.current?.moduleType, "LOCATION_FILING");
    assert.equal(g.waitingOn, "Leadership (demo)");
    assert.equal(g.waitingNote, "Boss + CEO approval");
  });

  it("Amber: approved token advance waiting for HO's payment", () => {
    const pf: PendingFrom = { stage: "record", names: ["HO (demo)"], ids: ["u3"], team: "HO", teamKeys: ["HO"], note: "Token advance payment", viaStep: null, since: null, text: "" };
    let s = done(flow(), "LOCATION_FILING", "LANDLORD_CHECK");
    s = set(s, "TOKEN_ADVANCE", { status: "COMPLETED", approvalStatus: "APPROVED", details: {}, pendingFrom: pf });
    const g = storeGlance(store, s, today);
    assert.equal(g.state, "AMBER");
    assert.equal(g.stateText, "waiting for token advance payment");
    assert.equal(g.waitingNote, "Token advance payment");
  });

  it("Amber: the step due first is the current step", () => {
    let s = set(flow(), "LOCATION_FILING", { status: "IN_PROGRESS", plannedEnd: d("2026-12-17") });
    s = set(s, "INTERIORS_QUOTE", { status: "IN_PROGRESS", plannedEnd: d("2026-12-15") });
    const g = storeGlance(store, s, today);
    assert.equal(g.current?.moduleType, "INTERIORS_QUOTE");
    assert.equal(g.stateText, "due tomorrow");
  });

  it("Green: the first open step that can be worked on now; nobody assigned is said so", () => {
    const unassigned: PendingFrom = { stage: "work", names: [], ids: [], team: "State Admin, ASM", teamKeys: ["STATE_ADMIN", "ASM"], note: "not assigned yet", viaStep: null, since: null, text: "" };
    let s = done(flow(), "LOCATION_FILING");
    s = set(s, "LANDLORD_CHECK", { pendingFrom: unassigned });
    s = s.map((x) => (["LOCATION_FILING", "LANDLORD_CHECK", "INTERIORS_QUOTE"].includes(x.moduleType) ? x : { ...x, waiting: true }));
    const g = storeGlance(store, s, today);
    assert.equal(g.state, "GREEN");
    assert.equal(g.stateText, "on track");
    assert.equal(g.current?.moduleType, "LANDLORD_CHECK");
    assert.equal(g.waitingOn, "Not assigned");
    assert.equal(g.waitingNote, "State Admin, ASM");
  });

  it("Done once launched: no current step, the launch date is the soft launch", () => {
    const all = done(flow(), ...MODULE_DEFINITIONS.map((m) => m.moduleType));
    const g = storeGlance({ overallStatus: "LAUNCHED", actualLaunchDate: "2026-12-09", targetLaunchDate: "2026-12-12" }, all, today);
    assert.equal(g.state, "DONE");
    assert.equal(g.stateText, "launched");
    assert.equal(g.current, null);
    assert.equal(g.waitingOn, null);
    assert.equal(g.launchDate, "2026-12-09");
    assert.equal(g.doneCount, 21);
  });

  it("On hold set by HQ wins over a late step and waits on nobody", () => {
    const s = set(flow(), "LOCATION_FILING", { status: "IN_PROGRESS", plannedEnd: d("2026-12-01"), pendingFrom: work("Arjun") });
    const g = storeGlance({ ...store, overallStatus: "ON_HOLD" }, s, today);
    assert.equal(g.state, "ON_HOLD");
    assert.equal(g.waitingOn, null);
    assert.equal(g.otherLate, 0);
  });

  it("21 dots in SOP order, one current, stages marked", () => {
    const g = storeGlance(store, set(flow(), "LOCATION_FILING", { status: "IN_PROGRESS" }), today);
    assert.equal(g.dots.length, 21);
    assert.deepEqual(
      g.dots.map((x) => x.moduleType),
      [...MODULE_DEFINITIONS].sort((a, b) => a.sortOrder - b.sortOrder).map((m) => m.moduleType),
    );
    assert.equal(g.dots.filter((x) => x.current).length, 1);
    assert.equal(new Set(g.dots.map((x) => x.stage)).size, 9);
  });

  it("most urgent first: Red (most days late first), Amber, Green, Done", () => {
    const red5 = storeGlance(store, set(flow(), "LOCATION_FILING", { status: "IN_PROGRESS", plannedEnd: d("2026-12-09") }), today);
    const red1 = storeGlance(store, set(flow(), "LOCATION_FILING", { status: "IN_PROGRESS", plannedEnd: d("2026-12-13") }), today);
    const amber = storeGlance(store, set(flow(), "LOCATION_FILING", { status: "IN_PROGRESS", plannedEnd: d("2026-12-15") }), today);
    const green = storeGlance(store, flow(), today);
    const launched = storeGlance({ ...store, overallStatus: "LAUNCHED", actualLaunchDate: "2026-12-01" }, flow(), today);
    const order = [launched, green, red1, amber, red5].sort((a, b) => a.urgency - b.urgency);
    assert.deepEqual(order, [red5, red1, amber, green, launched]);
  });
});
