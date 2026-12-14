import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canViewStore, storeScope } from "../src/lib/auth/access";
import { can } from "../src/lib/auth/permissions";
import { departmentsOf, isTeamKey, teamsLabel } from "../src/lib/teams";
import { MODULE_DEFINITIONS } from "../src/modules";

const kaStore = { ownerId: "owner-1", state: "KA" };

describe("store access (spec: Users and roles)", () => {
  it("SuperAdmin sees all stores", () => {
    const u = { id: "hq", role: "SUPER_ADMIN" as const, regionStates: [] };
    assert.deepEqual(storeScope(u), {});
    assert.equal(canViewStore(u, kaStore), true);
  });

  it("Regional Manager sees only stores in assigned states", () => {
    const u = { id: "rm", role: "REGIONAL_MANAGER" as const, regionStates: ["KA", "KL"] };
    assert.deepEqual(storeScope(u), { state: { in: ["KA", "KL"] } });
    assert.equal(canViewStore(u, kaStore), true);
    assert.equal(canViewStore(u, { ownerId: "owner-1", state: "TN" }), false);
  });

  it("Regional Manager with no states sees nothing", () => {
    const u = { id: "rm", role: "REGIONAL_MANAGER" as const, regionStates: [] };
    assert.equal(canViewStore(u, kaStore), false);
  });

  it("Store Owner sees only their own stores", () => {
    const u = { id: "owner-1", role: "STORE_OWNER" as const, regionStates: ["KA"] };
    assert.deepEqual(storeScope(u), { ownerId: "owner-1" });
    assert.equal(canViewStore(u, kaStore), true);
    assert.equal(canViewStore({ ...u, id: "owner-2" }, kaStore), false);
  });
});

describe("Sangeetha team members", () => {
  it("see all stores without states, or only their states", () => {
    const all = { id: "t", role: "TEAM_MEMBER" as const, regionStates: [], teams: ["ACCOUNTS"] };
    assert.deepEqual(storeScope(all), {});
    assert.equal(canViewStore(all, kaStore), true);
    const ka = { ...all, regionStates: ["KA"] };
    assert.equal(canViewStore(ka, kaStore), true);
    assert.equal(canViewStore(ka, { ownerId: "owner-1", state: "TN" }), false);
  });
});

describe("step permissions (who fills in / approves)", () => {
  const owner = { id: "owner-1", role: "STORE_OWNER" as const, regionStates: [] };
  const hq = { id: "hq", role: "SUPER_ADMIN" as const, regionStates: [] };
  const accounts = { id: "a", role: "TEAM_MEMBER" as const, regionStates: [], teams: ["ACCOUNTS"] };
  const rk = { id: "rk", role: "TEAM_MEMBER" as const, regionStates: [], teams: ["RK"] };
  const step = (moduleType: string) => {
    const d = MODULE_DEFINITIONS.find((m) => m.moduleType === moduleType)!;
    return { editTeams: d.editTeams, approverTeam: d.approverTeam };
  };

  it("store owner fills in Location filing and Key received for their own store only", () => {
    assert.equal(can.editModule(owner, kaStore, step("LOCATION_FILING")), true);
    assert.equal(can.editModule(owner, kaStore, step("KEY_HANDOVER")), true);
    assert.equal(can.editModule(owner, kaStore, step("LANDLORD_CHECK")), false);
    assert.equal(can.editModule({ ...owner, id: "owner-2" }, kaStore, step("LOCATION_FILING")), false);
  });

  it("Accounts manages the landlord check and token advance; RK approves the landlord check and handover", () => {
    assert.equal(can.editModule(accounts, kaStore, step("LANDLORD_CHECK")), true);
    assert.equal(can.editModule(accounts, kaStore, step("MARKETING")), false);
    assert.equal(can.approveModule(accounts, kaStore, step("TOKEN_ADVANCE")), true);
    assert.equal(can.approveModule(accounts, kaStore, step("LANDLORD_CHECK")), false);
    assert.equal(can.approveModule(rk, kaStore, step("LANDLORD_CHECK")), true);
    assert.equal(can.approveModule(rk, kaStore, step("KEY_HANDOVER")), true);
    assert.equal(can.approveModule(owner, kaStore, step("LOCATION_FILING")), false);
  });

  it("steps without an approver cannot be approved by a team; HQ can do everything", () => {
    assert.equal(can.approveModule(accounts, kaStore, step("MARKETING")), false);
    assert.equal(can.editModule(hq, kaStore, step("MARKETING")), true);
    assert.equal(can.approveModule(hq, kaStore, step("LOCATION_FILING")), true);
  });
});

describe("decisions of 21 Nov 2026", () => {
  const member = (teams: string[]) => ({ id: "m", role: "TEAM_MEMBER" as const, regionStates: [], teams });

  it("only people marked 'Can create new stores' (Manju, RK) and HQ create stores; store owners do not", () => {
    assert.equal(can.createStore(member(["RK", "STORE_CREATOR"])), true);
    assert.equal(can.createStore(member(["STORE_CREATOR"])), true);
    assert.equal(can.createStore(member(["RK"])), false);
    assert.equal(can.createStore(member(["STATE_ADMIN", "ASM"])), false);
    assert.equal(can.createStore({ id: "hq", role: "SUPER_ADMIN" as const, regionStates: [] }), true);
    assert.equal(can.createStore({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [], teams: ["STORE_CREATOR"] }), false);
  });

  it("landlord KYC is visible to Accounts only — not HQ, Legal, HO, Boss + CEO or the step 1 team", () => {
    assert.equal(can.viewSensitive(member(["ACCOUNTS"]), kaStore), true);
    for (const t of ["LEGAL", "HO", "LEADERSHIP", "ASM", "STATE_ADMIN", "BH", "SALES"]) assert.equal(can.viewSensitive(member([t]), kaStore), false, t);
    assert.equal(can.viewSensitive({ id: "hq", role: "SUPER_ADMIN" as const, regionStates: [] }, kaStore), false);
    assert.equal(can.viewSensitive({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [] }, kaStore), false);
    assert.equal(can.viewSensitive({ ...member(["ACCOUNTS"]), regionStates: ["TN"] }, kaStore), false, "Accounts outside the store's region");
  });

  it("'Can create new stores' is an extra right, not a department", () => {
    assert.deepEqual(departmentsOf(["RK", "STORE_CREATOR"]), ["RK"]);
    assert.equal(teamsLabel(["RK", "STORE_CREATOR"]), "RK");
    assert.equal(isTeamKey("STORE_CREATOR"), false);
  });

  it("final designs are approved by Sumanth ('Approves final designs') or HQ only", () => {
    assert.equal(can.approveDesign(member(["DESIGN_APPROVER"]), kaStore), true);
    for (const t of ["INTERIORS", "MARKETING", "LEADERSHIP", "RK"]) assert.equal(can.approveDesign(member([t]), kaStore), false, t);
    assert.equal(can.approveDesign({ id: "hq", role: "SUPER_ADMIN" as const, regionStates: [] }, kaStore), true);
    assert.equal(can.approveDesign({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [], teams: ["DESIGN_APPROVER"] }, kaStore), false);
    assert.deepEqual(departmentsOf(["DESIGN_APPROVER", "SITE_PHOTOS"]), []);
  });

  it("snags: the department or the responsible person fixes; Manju ('Closes snags') or HQ closes (14 Dec 2026)", () => {
    const snag = { team: "INTERIORS", raisedById: "x", assigneeId: "fixer" };
    assert.equal(can.fixSnag(member(["INTERIORS"]), kaStore, snag), true);
    assert.equal(can.fixSnag(member(["HR"]), kaStore, snag), false);
    assert.equal(can.fixSnag({ ...member(["HR"]), id: "fixer" }, kaStore, snag), true, "the responsible person");
    assert.equal(can.fixSnag({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [] }, kaStore, snag), true);
    assert.equal(can.closeSnag(member(["SNAG_CLOSER"]), kaStore), true);
    assert.equal(can.closeSnag(member(["INTERIORS"]), kaStore), false);
    assert.equal(can.closeSnag(member(["RK"]), kaStore), false);
    assert.equal(can.closeSnag({ ...member(["HR"]), id: "x" }, kaStore), false, "logging a snag does not let you close it");
    assert.equal(can.closeSnag({ id: "hq", role: "SUPER_ADMIN" as const, regionStates: [] }, kaStore), true);
    assert.equal(can.closeSnag({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [], teams: ["SNAG_CLOSER"] }, kaStore), false);
    assert.equal(can.closeSnag({ ...member(["SNAG_CLOSER"]), regionStates: ["TN"] }, kaStore), false, "only stores they can see");
    assert.equal(isTeamKey("SNAG_CLOSER"), false);
  });

  it("snags: the person who logged it, a Regional Manager or a store creator can change who is responsible", () => {
    const snag = { raisedById: "x" };
    assert.equal(can.assignSnag({ ...member(["HR"]), id: "x" }, kaStore, snag), true);
    assert.equal(can.assignSnag({ id: "rm", role: "REGIONAL_MANAGER" as const, regionStates: ["KA"] }, kaStore, snag), true);
    assert.equal(can.assignSnag(member(["STORE_CREATOR"]), kaStore, snag), true);
    assert.equal(can.assignSnag(member(["INTERIORS"]), kaStore, snag), false);
    assert.equal(can.assignSnag({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [] }, kaStore, snag), false);
  });

  it("landlord PAN: Accounts and Legal see it (14 Dec 2026); other details stay Accounts-only", () => {
    assert.equal(can.viewSensitiveField(member(["LEGAL"]), kaStore, "landlordPan"), true);
    assert.equal(can.viewSensitiveField(member(["ACCOUNTS"]), kaStore, "landlordPan"), true);
    assert.equal(can.viewSensitiveField(member(["LEGAL"]), kaStore, "bankAccount"), false);
    assert.equal(can.viewSensitiveField(member(["ACCOUNTS"]), kaStore, "bankAccount"), true);
    assert.equal(can.viewSensitiveField(member(["INTERIORS"]), kaStore, "landlordPan"), false);
    assert.equal(can.viewSensitiveField({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [], teams: ["LEGAL"] }, kaStore, "landlordPan"), false);
  });

  it("APX PO number: recorded by people marked 'Records the APX PO number' (Manju, Mahesh, Shwetha)", () => {
    const apx = MODULE_DEFINITIONS.find((m) => m.moduleType === "TOKEN_ADVANCE")?.afterApproval?.find((a) => a.key === "apxPo");
    assert.deepEqual(apx?.teams, ["APX_PO"]);
    assert.equal(isTeamKey("APX_PO"), false);
  });

  it("daily site photos: Manju ('Posts daily site photos') for every step, a department for its own steps", () => {
    const furniture = { editTeams: ["MARKETING", "INTERIORS"], approverTeam: null };
    assert.equal(can.postSitePhotos(member(["SITE_PHOTOS"]), kaStore, furniture), true);
    assert.equal(can.postSitePhotos(member(["INTERIORS"]), kaStore, furniture), true);
    assert.equal(can.postSitePhotos(member(["HR"]), kaStore, furniture), false);
    assert.equal(can.postSitePhotos({ id: "owner-1", role: "STORE_OWNER" as const, regionStates: [], teams: ["SITE_PHOTOS"] }, kaStore, furniture), false);
  });
});

describe("launch-flow step definitions", () => {
  it("has 21 SOP steps (gates, legal, pre-key, on-site, 8 department tracks, soft launch) with unique types and orders", () => {
    assert.equal(MODULE_DEFINITIONS.length, 21);
    assert.equal(new Set(MODULE_DEFINITIONS.map((m) => m.moduleType)).size, 21);
    assert.equal(new Set(MODULE_DEFINITIONS.map((m) => m.sortOrder)).size, 21);
    assert.equal(MODULE_DEFINITIONS.filter((m) => m.group === "track").length, 8);
    assert.equal(MODULE_DEFINITIONS.filter((m) => m.group === "site").length, 4);
  });

  it("approvers follow the SOP: Boss + CEO, RK, Accounts, none for Legal, RK (key handover and interiors quotation); departments mark green", () => {
    const approvers = Object.fromEntries(MODULE_DEFINITIONS.map((m) => [m.moduleType, m.approverTeam]));
    assert.equal(approvers.LOCATION_FILING, "LEADERSHIP");
    assert.equal(approvers.LANDLORD_CHECK, "RK");
    assert.equal(approvers.TOKEN_ADVANCE, "ACCOUNTS");
    assert.equal(approvers.LEGAL_STATUTORY, null);
    assert.equal(approvers.KEY_HANDOVER, "RK");
    assert.equal(approvers.INTERIORS_QUOTE, "RK");
    assert.equal(approvers.SOFT_LAUNCH, null);
    assert.deepEqual(MODULE_DEFINITIONS.find((m) => m.moduleType === "SOFT_LAUNCH")?.editTeams, ["ASM"], "the ASM marks the soft launch done");
    for (const m of MODULE_DEFINITIONS.filter((x) => x.group === "track" || x.group === "site")) assert.equal(m.approverTeam, null, m.moduleType);
  });

  it("every team used by a step exists", () => {
    for (const m of MODULE_DEFINITIONS) {
      for (const t of [...m.editTeams, ...(m.approverTeam ? [m.approverTeam] : [])]) assert.ok(t === "STORE_OWNER" || isTeamKey(t), `${m.moduleType}: ${t}`);
    }
  });

  it("field keys are unique within each step", () => {
    for (const m of MODULE_DEFINITIONS) {
      const keys = m.fields.map((f) => f.key);
      assert.equal(new Set(keys).size, keys.length, m.moduleType);
    }
  });
});
