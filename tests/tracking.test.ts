import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { can } from "../src/lib/auth/permissions";
import { parseDateOnly } from "../src/lib/dates";
import { floorsLabel, legacyFloor, sortFloors, storeFloors } from "../src/lib/floors";
import { stateCodeFromName } from "../src/lib/india-states";
import { checkModuleRules, type ModuleRuleInput } from "../src/lib/module-rules";
import { combine, parseIndiaPost, parseNominatim, PIN_RE } from "../src/lib/pincode";
import { defaultAssignee, joinNames, pendingFromAll, stepStatusLabel, teamMembers, type Person, type StepForPending } from "../src/lib/responsibility";
import { computeTat, daysLate, plannedDays, tatDays, tatLabel } from "../src/lib/tat";
import { MODULE_DEFINITIONS } from "../src/modules";

// Decisions after the 1 Dec 2026 demo: responsible person + pending from + TAT per step, floors as
// a multi-select, PIN code lookup.

describe("TAT = completion date − start date", () => {
  const today = "2026-12-04";
  it("completed: final TAT in days (same day = 0)", () => {
    const t = computeTat({ status: "COMPLETED", actualStart: "2026-12-01", actualEnd: "2026-12-04" }, today);
    assert.deepEqual(t, { kind: "completed", days: 3, start: "2026-12-01", end: "2026-12-04" });
    assert.equal(tatLabel(t), "3 days");
    assert.equal(tatDays(t), 3);
    assert.equal(tatLabel(computeTat({ status: "COMPLETED", actualStart: "2026-12-04", actualEnd: "2026-12-04" }, today)), "0 days (same day)");
    assert.equal(tatLabel(computeTat({ status: "COMPLETED", actualStart: "2026-12-03", actualEnd: "2026-12-04" }, today)), "1 day");
  });

  it("completed without an end date: the day it was marked Completed (India time)", () => {
    // 2 Dec 20:00 UTC is 3 Dec 01:30 in India.
    const t = computeTat({ status: "COMPLETED", actualStart: "2026-12-01", actualEnd: null, completedAt: "2026-12-02T20:00:00.000Z" }, today);
    assert.equal(t.kind === "completed" && t.end, "2026-12-03");
    assert.equal(tatDays(t), 2);
  });

  it("started, not completed: days elapsed so far (in progress, blocked, sent back)", () => {
    for (const status of ["IN_PROGRESS", "BLOCKED"] as const) {
      const t = computeTat({ status, actualStart: "2026-11-29", actualEnd: null }, today);
      assert.equal(t.kind, "running");
      assert.equal(tatLabel(t), "5 days so far");
    }
    // An old end date of a reopened step is ignored while it is open.
    assert.equal(tatDays(computeTat({ status: "IN_PROGRESS", actualStart: "2026-11-29", actualEnd: "2026-11-30" }, today)), 5);
  });

  it("not started: Not Started", () => {
    const t = computeTat({ status: "NOT_STARTED", actualStart: null, actualEnd: null }, today);
    assert.equal(tatLabel(t), "Not Started");
    assert.equal(tatDays(t), null);
  });

  it("missing or inconsistent dates are reported, never a negative TAT", () => {
    assert.equal(tatLabel(computeTat({ status: "IN_PROGRESS", actualStart: null, actualEnd: null }, today)), "Start date missing");
    assert.equal(computeTat({ status: "COMPLETED", actualStart: "2026-12-04", actualEnd: "2026-12-01" }, today).kind, "unknown");
    assert.equal(tatLabel(computeTat({ status: "IN_PROGRESS", actualStart: "2026-12-10", actualEnd: null }, today)), "Start date is in the future");
    assert.equal(computeTat({ status: "COMPLETED", actualStart: "2026-12-01", actualEnd: null }, today).kind, "unknown");
  });

  it("planned days and days late against the due date", () => {
    assert.equal(plannedDays("2026-12-01", "2026-12-08"), 7);
    assert.equal(plannedDays(null, "2026-12-08"), null);
    const done = computeTat({ status: "COMPLETED", actualStart: "2026-12-01", actualEnd: "2026-12-04" }, today);
    assert.equal(daysLate(done, "2026-12-02", today), 2);
    assert.equal(daysLate(done, "2026-12-10", today), 0);
    const open = computeTat({ status: "IN_PROGRESS", actualStart: "2026-12-01", actualEnd: null }, today);
    assert.equal(daysLate(open, "2026-12-01", today), 3);
    assert.equal(daysLate(open, null, today), null);
  });
});

describe("step date validation", () => {
  const base = (next: Partial<ModuleRuleInput["next"]>, patch: Partial<ModuleRuleInput> = {}): ModuleRuleInput => ({
    moduleType: "HR",
    current: { status: "IN_PROGRESS", approvalStatus: "PENDING" },
    missingPrerequisites: [],
    photoCount: 0,
    minPhotos: 0,
    ...patch,
    next: { status: "IN_PROGRESS", blockerReason: null, actualStart: null, actualEnd: null, plannedStart: null, plannedEnd: null, ...next },
  });
  const today = parseDateOnly("2026-12-04");

  it("a completed step needs its start date (for the TAT)", () => {
    assert.ok(checkModuleRules(base({ status: "COMPLETED", actualEnd: today })).actualStart);
    assert.equal(checkModuleRules(base({ status: "COMPLETED", actualStart: parseDateOnly("2026-12-01"), actualEnd: today })).actualStart, undefined);
  });

  it("the completion date cannot be before the start date", () => {
    assert.ok(checkModuleRules(base({ actualStart: parseDateOnly("2026-12-03"), actualEnd: parseDateOnly("2026-12-01") })).actualEnd);
  });

  it("actual dates entered or changed cannot be in the future; saved ones are not re-checked", () => {
    const future = parseDateOnly("2026-12-06");
    assert.ok(checkModuleRules(base({ actualStart: future }, { today })).actualStart);
    assert.ok(checkModuleRules(base({ actualStart: parseDateOnly("2026-12-01"), actualEnd: future }, { today })).actualEnd);
    assert.equal(checkModuleRules(base({ actualStart: today, actualEnd: today }, { today })).actualStart, undefined);
    assert.equal(checkModuleRules(base({ actualStart: future }, { today, stored: { actualStart: parseDateOnly("2026-12-06"), actualEnd: null } })).actualStart, undefined);
    // Without today (older callers) the rule is off.
    assert.equal(checkModuleRules(base({ actualStart: future })).actualStart, undefined);
  });
});

describe("responsible person and pending from", () => {
  const store = { state: "KA", ownerId: "owner" };
  const people: Person[] = [
    { id: "owner", name: "Arjun (owner)", role: "STORE_OWNER", teams: [], regionStates: [] },
    { id: "hq", name: "HQ Admin", role: "SUPER_ADMIN", teams: [], regionStates: [] },
    { id: "sa-ka", name: "Suresh (State Admin KA)", role: "TEAM_MEMBER", teams: ["STATE_ADMIN"], regionStates: ["KA"] },
    { id: "sa-tn", name: "Tamil (State Admin TN)", role: "TEAM_MEMBER", teams: ["STATE_ADMIN"], regionStates: ["TN"] },
    { id: "int", name: "Ravi (Interiors)", role: "TEAM_MEMBER", teams: ["INTERIORS"], regionStates: [] },
    { id: "boss", name: "Boss", role: "TEAM_MEMBER", teams: ["LEADERSHIP"], regionStates: [] },
    { id: "ceo", name: "CEO", role: "TEAM_MEMBER", teams: ["LEADERSHIP"], regionStates: [] },
    { id: "rk", name: "RK", role: "TEAM_MEMBER", teams: ["RK"], regionStates: [] },
    { id: "acc", name: "Accounts", role: "TEAM_MEMBER", teams: ["ACCOUNTS"], regionStates: [] },
  ];

  it("team members are the people who can see the store (State Admin of another state is not)", () => {
    assert.deepEqual(
      teamMembers(people, store, ["STATE_ADMIN"]).map((p) => p.id),
      ["sa-ka"],
    );
    assert.deepEqual(
      teamMembers(people, store, ["STORE_OWNER", "STATE_ADMIN"]).map((p) => p.id),
      ["owner", "sa-ka"],
    );
  });

  it("default responsible person: the one person who can do it, else the one in the store's state, else nobody", () => {
    assert.equal(defaultAssignee(people, store, ["INTERIORS"]), "int");
    assert.equal(defaultAssignee(people, store, ["STATE_ADMIN", "INTERIORS"]), "sa-ka");
    assert.equal(defaultAssignee(people, store, ["LEADERSHIP"]), null);
    assert.equal(defaultAssignee(people, store, ["HR"]), null);
    // Location filing: the store owner leads it.
    assert.equal(defaultAssignee(people, store, ["STORE_OWNER", "ASM", "SALES", "BH", "STATE_ADMIN"]), "owner");
    // Key received: State Admin first, the owner also allowed → the state's State Admin.
    assert.equal(defaultAssignee(people, store, ["STATE_ADMIN", "STORE_OWNER"]), "sa-ka");
  });

  const step = (moduleType: string, patch: Partial<StepForPending> = {}): StepForPending => {
    const d = MODULE_DEFINITIONS.find((m) => m.moduleType === moduleType)!;
    return {
      moduleType,
      displayName: d.displayName,
      code: d.code,
      status: "NOT_STARTED",
      approvalStatus: "PENDING",
      details: {},
      editTeams: d.editTeams,
      approverTeam: d.approverTeam,
      assignee: null,
      actualStart: null,
      completedAt: null,
      approvedAt: null,
      ...patch,
    };
  };

  it("work with the responsible person; waiting for approval with the approvers; later steps with whoever holds the earlier one", () => {
    const loc = step("LOCATION_FILING", { status: "IN_PROGRESS", actualStart: "2026-12-01", assignee: { id: "owner", name: "Arjun (owner)" } });
    const landlord = step("LANDLORD_CHECK");
    let p = pendingFromAll([loc, landlord], people, store);
    assert.equal(p.get("LOCATION_FILING")?.stage, "work");
    assert.equal(p.get("LOCATION_FILING")?.text, "Arjun (owner)");
    assert.equal(p.get("LOCATION_FILING")?.since, "2026-12-01");
    assert.equal(p.get("LANDLORD_CHECK")?.stage, "earlier");
    assert.deepEqual(p.get("LANDLORD_CHECK")?.ids, ["owner"]);
    assert.match(p.get("LANDLORD_CHECK")?.text ?? "", /Arjun \(owner\) — on 1 Location filing/);

    p = pendingFromAll([{ ...loc, status: "COMPLETED", completedAt: "2026-12-03T06:00:00.000Z" }, landlord], people, store);
    assert.equal(p.get("LOCATION_FILING")?.stage, "approval");
    assert.deepEqual(p.get("LOCATION_FILING")?.ids, ["boss", "ceo"]);
    assert.equal(p.get("LOCATION_FILING")?.since, "2026-12-03");

    p = pendingFromAll([{ ...loc, status: "COMPLETED", approvalStatus: "APPROVED" }, landlord], people, store);
    assert.equal(p.get("LOCATION_FILING"), null);
    assert.equal(p.get("LANDLORD_CHECK")?.stage, "work");
    assert.equal(p.get("LANDLORD_CHECK")?.text, `Not assigned (${p.get("LANDLORD_CHECK")?.team})`);
    assert.equal(p.get("LANDLORD_CHECK")?.names.length, 0);
  });

  it("approved token advance stays pending with the team that records the HO payment", () => {
    const def = MODULE_DEFINITIONS.find((m) => m.moduleType === "TOKEN_ADVANCE")!;
    const gate = def.afterApproval?.find((a) => a.gate);
    assert.ok(gate, "token advance has a gating record");
    const steps = ["LOCATION_FILING", "LANDLORD_CHECK"].map((t) => step(t, { status: "COMPLETED", approvalStatus: "APPROVED", details: {} }));
    const token = step("TOKEN_ADVANCE", { status: "COMPLETED", approvalStatus: "APPROVED", approvedAt: "2026-12-02T05:00:00.000Z" });
    const p = pendingFromAll([...steps, token], people, store).get("TOKEN_ADVANCE");
    assert.equal(p?.stage, "record");
    assert.equal(p?.note, gate.label);
    assert.equal(stepStatusLabel(token, false), "Approved — record pending");
  });

  it("status words for reports", () => {
    assert.equal(stepStatusLabel(step("HR"), true), "Not Started (waiting for an earlier step)");
    assert.equal(stepStatusLabel(step("HR", { status: "IN_PROGRESS", approvalStatus: "REJECTED" }), false), "Sent back");
    assert.equal(stepStatusLabel(step("HR", { status: "COMPLETED", approvalStatus: "APPROVED" }), false), "Done");
  });

  it("names are joined for one line", () => {
    assert.equal(joinNames(["A"]), "A");
    assert.equal(joinNames(["A", "B"]), "A or B");
    assert.equal(joinNames(["A", "B", "C", "D", "E"]), "A, B, C +2 more");
  });
});

describe("responsible person: permissions", () => {
  const kaStore = { ownerId: "owner-1", state: "KA" };
  const hr = MODULE_DEFINITIONS.find((m) => m.moduleType === "HR")!;
  const stepRef = (assigneeId: string | null) => ({ editTeams: hr.editTeams, approverTeam: hr.approverTeam, assigneeId });
  const marketing = { id: "mk", role: "TEAM_MEMBER" as const, regionStates: [], teams: ["MARKETING"] };
  const owner = { id: "owner-1", role: "STORE_OWNER" as const, regionStates: [] };

  it("the responsible person can fill in the step even outside its team; others still cannot", () => {
    assert.equal(can.editModule(marketing, kaStore, stepRef(null)), false);
    assert.equal(can.editModule(marketing, kaStore, stepRef("mk")), true);
    assert.equal(can.editModule(marketing, kaStore, stepRef("someone-else")), false);
    assert.equal(can.editModule(owner, kaStore, stepRef("owner-1")), true);
    assert.equal(can.editModule({ ...owner, id: "owner-2" }, kaStore, stepRef("owner-2")), false);
  });

  it("HQ, the regional manager of the state and store creators choose the responsible person", () => {
    assert.equal(can.assignSteps({ id: "hq", role: "SUPER_ADMIN", regionStates: [] }, kaStore), true);
    assert.equal(can.assignSteps({ id: "rm", role: "REGIONAL_MANAGER", regionStates: ["KA"] }, kaStore), true);
    assert.equal(can.assignSteps({ id: "rm2", role: "REGIONAL_MANAGER", regionStates: ["TN"] }, kaStore), false);
    assert.equal(can.assignSteps({ id: "manju", role: "TEAM_MEMBER", regionStates: [], teams: ["STORE_CREATOR"] }, kaStore), true);
    assert.equal(can.assignSteps(marketing, kaStore), false);
    assert.equal(can.assignSteps(owner, kaStore), false);
  });
});

describe("floors (multi-select)", () => {
  it("labels in building order, with the Other description", () => {
    assert.deepEqual(sortFloors(["OTHER", "FIRST", "GROUND"]), ["GROUND", "FIRST", "OTHER"]);
    assert.equal(floorsLabel(["FIRST", "GROUND"], null), "Ground Floor, First Floor");
    assert.equal(floorsLabel(["GROUND", "OTHER"], " Mezzanine "), "Ground Floor, Other: Mezzanine");
    assert.equal(floorsLabel([], null), null);
  });

  it("stores saved before 4 Dec 2026 show their single floor", () => {
    assert.deepEqual(storeFloors({ floors: [], floor: "FIRST" }), ["FIRST"]);
    assert.deepEqual(storeFloors({ floors: ["GROUND", "SECOND"], floor: "GROUND" }), ["GROUND", "SECOND"]);
    assert.deepEqual(storeFloors({ floors: [], floor: null }), []);
  });

  it("the legacy single floor column gets a value the older app version knows", () => {
    assert.equal(legacyFloor(["SECOND", "FIRST"]), "FIRST");
    assert.equal(legacyFloor(["SECOND"]), "OTHER");
    assert.equal(legacyFloor([]), null);
  });
});

describe("PIN code lookup", () => {
  it("accepts 6-digit Indian PIN codes only", () => {
    assert.ok(PIN_RE.test("560011"));
    for (const bad of ["060011", "56001", "5600111", "56OO11", ""]) assert.ok(!PIN_RE.test(bad), bad);
  });

  const indiaPost = [
    {
      Status: "Success",
      PostOffice: [
        { Name: "Jayanagar H.O", District: "Bangalore", State: "Karnataka", DeliveryStatus: "Non-Delivery", Pincode: "560011" },
        { Name: "Jayanagar West", District: "Bangalore", State: "Karnataka", DeliveryStatus: "Delivery", Pincode: "560011" },
      ],
    },
  ];

  it("India Post: state, district and localities (delivery offices first)", () => {
    const r = parseIndiaPost(indiaPost, "560011");
    assert.deepEqual(r, { found: true, state: "Karnataka", district: "Bangalore", localities: ["Jayanagar West", "Jayanagar H.O"] });
    assert.deepEqual(parseIndiaPost([{ Status: "Error", PostOffice: null }], "999999"), { found: false });
    assert.deepEqual(parseIndiaPost("garbage", "560011"), { found: false });
  });

  it("OpenStreetMap: a position inside India, else nothing", () => {
    assert.deepEqual(parseNominatim([{ lat: "12.9250001", lon: "77.5938", address: { city: "Bengaluru", state: "Karnataka" } }]), {
      lat: 12.925,
      lng: 77.5938,
      city: "Bengaluru",
      state: "Karnataka",
    });
    assert.equal(parseNominatim([{ lat: "51.5", lon: "-0.12" }]), null);
    assert.equal(parseNominatim([]), null);
  });

  it("combined answer; unknown PIN → 404; both services down → 502; one service down still answers", () => {
    const post = parseIndiaPost(indiaPost, "560011");
    const geo = { ...parseNominatim([{ lat: "12.925", lon: "77.5938", address: { city: "Bengaluru" } }])!, precision: "pincode" as const };
    const both = combine("560011", post, geo);
    assert.ok(both.ok);
    assert.equal(both.result.state?.code, "KA");
    assert.equal(both.result.city, "Bengaluru");
    assert.equal(both.result.district, "Bangalore");
    assert.deepEqual(both.result.sources, ["India Post", "OpenStreetMap"]);

    const unknown = combine("999999", { found: false }, null);
    assert.ok(!unknown.ok && unknown.status === 404);
    const down = combine("560011", null, null);
    assert.ok(!down.ok && down.status === 502);
    const postOnly = combine("560011", post, null);
    assert.ok(postOnly.ok && postOnly.result.location === null && postOnly.result.city === "Bangalore");
  });

  it("state names from the services map to the app's state codes", () => {
    assert.equal(stateCodeFromName("Tamil Nadu"), "TN");
    assert.equal(stateCodeFromName("KARNATAKA"), "KA");
    assert.equal(stateCodeFromName("Jammu & Kashmir"), "JK");
    assert.equal(stateCodeFromName("NCT of Delhi"), "DL");
    assert.equal(stateCodeFromName("Orissa"), "OD");
    assert.equal(stateCodeFromName("Atlantis"), null);
    assert.equal(stateCodeFromName(null), null);
  });
});
