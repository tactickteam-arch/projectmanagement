import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { completionData, ownDelay, type CompletionStepInput } from "../src/lib/completion";
import { boardView, delaysByDepartment, departmentView, isDepartment, stepStateFor, type BoardStep } from "../src/lib/department";
import { emailSenderFrom } from "../src/lib/email-config";
import { loginMode } from "../src/lib/auth/login-code";

// 23 Dec 2026 meeting: department filter, completion report, Microsoft 365 e-mail.

const step = (o: Partial<BoardStep> & Pick<BoardStep, "moduleType">): BoardStep => ({
  code: o.moduleType,
  name: o.moduleType,
  teams: [],
  done: false,
  status: "NOT_STARTED",
  overdue: false,
  daysLate: 0,
  plannedEnd: null,
  pendingStage: null,
  pendingTeams: [],
  viaStep: null,
  ...o,
});

describe("department filter", () => {
  it("knows the 16 departments and nothing else", () => {
    assert.ok(isDepartment("INTERIORS"));
    assert.ok(!isDepartment("STORE_OWNER"));
    assert.ok(!isDepartment("interiors"));
    assert.ok(!isDepartment(null));
  });

  it("a step is late, with them now, waiting for an earlier step, or done", () => {
    assert.equal(stepStateFor(step({ moduleType: "A", done: true }), "HR"), "done");
    assert.equal(stepStateFor(step({ moduleType: "A", overdue: true, daysLate: 3 }), "HR"), "late");
    assert.equal(stepStateFor(step({ moduleType: "A", pendingStage: "work", pendingTeams: ["HR"] }), "HR"), "now");
    assert.equal(stepStateFor(step({ moduleType: "A", pendingStage: "earlier", pendingTeams: ["HR"] }), "HR"), "waiting");
  });

  it("a store without any step of the department has no view", () => {
    assert.equal(departmentView([step({ moduleType: "A", teams: ["RK"] })], "HR"), null);
  });

  it("counts the department's steps and picks the latest one pending with them", () => {
    const v = departmentView(
      [
        step({ moduleType: "A", teams: ["HR"], done: true }),
        step({ moduleType: "B", teams: ["HR"], overdue: true, daysLate: 2, pendingStage: "work", pendingTeams: ["HR"] }),
        step({ moduleType: "C", teams: ["HR", "RK"], overdue: true, daysLate: 9, pendingStage: "approval", pendingTeams: ["RK"] }),
        step({ moduleType: "D", teams: ["HR"], overdue: true, daysLate: 5, pendingStage: "work", pendingTeams: ["HR"] }),
      ],
      "HR",
    );
    assert.ok(v);
    assert.equal(v.total, 4);
    assert.equal(v.done, 1);
    assert.equal(v.late, 3);
    assert.equal(v.lateWithThem, 2);
    assert.equal(v.maxLate, 9);
    assert.equal(v.focus?.moduleType, "D", "the worst late step that is with HR, not the one waiting on RK");
  });

  it("late steps by department: counts only steps held by that department now", () => {
    const rows = delaysByDepartment([
      { steps: [step({ moduleType: "A", overdue: true, daysLate: 4, pendingStage: "work", pendingTeams: ["INTERIORS"] }), step({ moduleType: "B", overdue: true, daysLate: 7, pendingStage: "earlier", pendingTeams: ["HR"] })] },
      { steps: [step({ moduleType: "A", overdue: true, daysLate: 1, pendingStage: "approval", pendingTeams: ["INTERIORS", "RK"] })] },
      { steps: [step({ moduleType: "A", done: true, overdue: false, pendingTeams: [] })] },
    ]);
    const interiors = rows.find((r) => r.dept === "INTERIORS");
    assert.deepEqual(interiors && { late: interiors.late, stores: interiors.stores, maxLate: interiors.maxLate }, { late: 2, stores: 2, maxLate: 4 });
    assert.ok(!rows.some((r) => r.dept === "HR"), "a step waiting for an earlier one is not HR's delay");
    assert.equal(rows[0].dept, "INTERIORS");
  });

  it("the board drops stores without the department and puts the most late with them first", () => {
    const mk = (id: string, steps: BoardStep[]) => ({ id, storeCode: id, glance: { state: "AMBER" as const, urgency: 0 }, steps });
    const { stores, views } = boardView(
      [
        mk("S1", [step({ moduleType: "A", teams: ["HR"], pendingStage: "work", pendingTeams: ["HR"] })]),
        mk("S2", [step({ moduleType: "A", teams: ["RK"] })]),
        mk("S3", [step({ moduleType: "A", teams: ["HR"], overdue: true, daysLate: 6, pendingStage: "work", pendingTeams: ["HR"] })]),
      ],
      { dept: "HR", sortByDept: true },
    );
    assert.deepEqual(stores.map((s) => s.id), ["S3", "S1"]);
    assert.equal(views?.size, 2);
  });

  it("no department or an unknown one: every store stays", () => {
    const list = [{ id: "S1", storeCode: "S1", glance: { state: "RED" as const, urgency: 0 }, steps: [] }];
    assert.equal(boardView(list, { dept: "NOPE" }).stores.length, 1);
    assert.equal(boardView(list, { board: "green" }).stores.length, 0);
  });
});

const cs = (o: Partial<CompletionStepInput> & Pick<CompletionStepInput, "moduleType">): CompletionStepInput => ({
  code: o.moduleType,
  displayName: o.moduleType,
  done: false,
  tat: { kind: "not_started" },
  plannedStart: null,
  plannedEnd: null,
  actualStart: null,
  completedOn: null,
  daysLate: null,
  overdue: false,
  tatDays: null,
  plannedDays: null,
  responsible: null,
  teams: "",
  editTeams: [],
  ...o,
});
const done = (moduleType: string, start: string, plannedEnd: string, end: string, late: number, editTeams: string[]) =>
  cs({ moduleType, done: true, tat: { kind: "completed", days: 1, start, end }, plannedStart: start, plannedEnd, actualStart: start, completedOn: end, daysLate: late, tatDays: 1, editTeams });

describe("completion report", () => {
  it("a step held up by a late earlier step only adds the days after it could start", () => {
    // Landlord check finished 5 days late; token advance was planned to start the day after its plan.
    const landlord = done("LANDLORD_CHECK", "2026-10-01", "2026-10-10", "2026-10-15", 5, ["STATE_ADMIN"]);
    const token = done("TOKEN_ADVANCE", "2026-10-11", "2026-10-20", "2026-10-27", 7, ["ACCOUNTS"]);
    assert.equal(ownDelay(token, [landlord, token], "2026-12-23"), 3, "7 days late, 4 of them waiting for the landlord check");
    assert.equal(ownDelay(landlord, [landlord, token], "2026-12-23"), 5);
  });

  it("an on-time step adds nothing", () => {
    const s = done("LOCATION_FILING", "2026-09-01", "2026-09-20", "2026-09-18", 0, ["STORE_OWNER"]);
    assert.equal(ownDelay(s, [s], "2026-12-23"), 0);
  });

  it("counts on time, late, open and done-before-the-tracker, and blames each department only for its own days (open late steps too)", () => {
    const steps = [
      done("LOCATION_FILING", "2026-09-01", "2026-09-20", "2026-09-18", 0, ["STORE_OWNER"]),
      done("LANDLORD_CHECK", "2026-10-01", "2026-10-10", "2026-10-15", 5, ["STATE_ADMIN"]),
      done("TOKEN_ADVANCE", "2026-10-11", "2026-10-20", "2026-10-27", 7, ["ACCOUNTS"]),
      cs({ moduleType: "LEGAL_STATUTORY", done: true, tat: { kind: "before_tracker", end: "2026-10-01" }, completedOn: "2026-10-01" }),
      cs({ moduleType: "KEY_HANDOVER", plannedStart: "2026-11-01", plannedEnd: "2026-11-10", overdue: true, daysLate: 2, editTeams: ["RK"] }),
    ];
    const d = completionData(steps, { keyHandoverDate: null, targetLaunchDate: "2026-12-20", actualLaunchDate: null }, "2026-12-23");
    assert.equal(d.total, 5);
    assert.equal(d.done, 4);
    assert.equal(d.onTime, 1);
    assert.equal(d.late, 2);
    assert.equal(d.beforeTracker, 1);
    assert.equal(d.open, 1);
    assert.equal(d.openLate, 1);
    assert.equal(d.launchSlip, 3, "today is 3 days past the target");
    assert.equal(d.keysToLaunch, null);
    assert.deepEqual(
      d.deptDelays.map((x) => [x.label, x.days]),
      [
        ["State Admin", 5],
        ["Accounts", 3],
        ["RK", 2],
      ],
    );
    assert.equal(d.worst[0].code, "LANDLORD_CHECK");
    assert.ok(d.stages.length > 0 && d.stages.every((s) => s.total > 0));
  });

  it("a launched store counts Day 0 to the launch", () => {
    const d = completionData([], { keyHandoverDate: "2026-11-13", targetLaunchDate: "2026-12-18", actualLaunchDate: "2026-12-18" }, "2026-12-23");
    assert.equal(d.keysToLaunch, 35);
    assert.equal(d.launchSlip, 0);
  });
});

describe("e-mail sender", () => {
  const m365 = { M365_TENANT_ID: "t", M365_CLIENT_ID: "c", M365_CLIENT_SECRET: "s", M365_SENDER: "storelaunch@sangeetha.com" };
  it("uses Microsoft 365 when all four settings are there, else Resend, else nothing", () => {
    assert.equal(emailSenderFrom(m365), "m365");
    assert.equal(emailSenderFrom({ ...m365, EMAIL_FROM: "a@b.com", RESEND_API_KEY: "k" }), "m365");
    assert.equal(emailSenderFrom({ ...m365, M365_SENDER: "" }), null);
    assert.equal(emailSenderFrom({ EMAIL_FROM: "a@b.com", RESEND_API_KEY: "k" }), "resend");
    assert.equal(emailSenderFrom({}), null);
  });
  it("sign-in switches to e-mail codes once Microsoft 365 is set up", () => {
    assert.equal(loginMode(m365), "code");
    assert.equal(loginMode({}), "password");
    assert.equal(loginMode({ ...m365, LOGIN_MODE: "password" }), "password");
  });
});
