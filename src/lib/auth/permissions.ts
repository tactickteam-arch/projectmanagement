import { DESIGN_APPROVER, SENSITIVE_FIELD_TEAMS, SENSITIVE_FILE_TAGS, SENSITIVE_FILE_TEAMS, SENSITIVE_VIEW_TEAMS, SITE_PHOTOS, SNAG_CLOSER, STORE_CREATOR, STORE_OWNER_TEAM } from "@/lib/teams";
import { canViewStore, type AccessSubject } from "./access";

/**
 * What each role may do. Checked on the server for every mutation; the UI uses the same
 * functions only to decide which buttons to show.
 *
 * Steps follow the launch flow: each step has teams that fill it in (`editTeams`, where
 * "STORE_OWNER" means the store's owner) and optionally a team that approves it
 * (`approverTeam`, e.g. Boss + CEO, RK, Accounts). SuperAdmin (HQ) can do both on every step.
 */
type StoreRef = { ownerId: string; state: string };
/** assigneeId: the step's responsible person at this store, who may fill it in too. */
type StepRef = { editTeams: readonly string[]; approverTeam: string | null; assigneeId?: string | null };

const inTeams = (u: AccessSubject, teams: readonly string[]) => (u.teams ?? []).some((t) => teams.includes(t));

export const can = {
  viewStore: (u: AccessSubject, s: StoreRef) => canViewStore(u, s),
  /** Create a new store: the people marked "Can create new stores" (Manju and RK), and HQ as admin. */
  createStore: (u: AccessSubject) => u.role === "SUPER_ADMIN" || (u.role !== "STORE_OWNER" && inTeams(u, [STORE_CREATOR])),
  editStoreMaster: (u: AccessSubject, s: StoreRef) =>
    u.role === "SUPER_ADMIN" || (u.role === "STORE_OWNER" && s.ownerId === u.id),
  /** Fill in a step: SuperAdmin; the store owner on owner steps; members of the step's teams; and
   * the person responsible for the step at this store (decided after the 1 Dec 2026 demo). */
  editModule: (u: AccessSubject, s: StoreRef, step: StepRef) => {
    if (u.role === "SUPER_ADMIN") return true;
    const assigned = !!step.assigneeId && step.assigneeId === u.id;
    if (u.role === "STORE_OWNER") return s.ownerId === u.id && (step.editTeams.includes(STORE_OWNER_TEAM) || assigned);
    return canViewStore(u, s) && (inTeams(u, step.editTeams) || assigned);
  },
  /** Choose the responsible person of a store's steps: HQ, the regional manager of the store's state,
   * and the people who create stores (Manju and RK). */
  assignSteps: (u: AccessSubject, s: StoreRef) =>
    u.role === "SUPER_ADMIN" ||
    (u.role === "REGIONAL_MANAGER" && canViewStore(u, s)) ||
    (u.role === "TEAM_MEMBER" && canViewStore(u, s) && inTeams(u, [STORE_CREATOR])),
  /** Approve or reject a step: SuperAdmin, or a member of the step's approver team. */
  approveModule: (u: AccessSubject, s: StoreRef, step: StepRef) => {
    if (u.role === "SUPER_ADMIN") return true;
    if (u.role === "STORE_OWNER" || !step.approverTeam) return false;
    return canViewStore(u, s) && inTeams(u, [step.approverTeam]);
  },
  /** See a landlord's KYC and bank details: Accounts (and Legal for the PAN). Everyone else (HQ included) sees them
   * hidden; the teams that fill in the step can still enter or replace them. */
  viewSensitive: (u: AccessSubject, s: StoreRef) => u.role !== "STORE_OWNER" && canViewStore(u, s) && inTeams(u, SENSITIVE_VIEW_TEAMS),
  /** See one KYC field: Accounts (all of them), or a team allowed that field (Legal: the PAN). */
  viewSensitiveField: (u: AccessSubject, s: StoreRef, key: string) =>
    u.role !== "STORE_OWNER" && canViewStore(u, s) && inTeams(u, [...SENSITIVE_VIEW_TEAMS, ...(SENSITIVE_FIELD_TEAMS[key] ?? [])]),
  /** Open a file. MOU files (may hold KYC) only for Accounts and Legal, and whoever uploaded them. */
  viewFile: (u: AccessSubject & { id: string }, s: StoreRef, file: { tag: string | null; uploadedById: string }) =>
    canViewStore(u, s) &&
    (!SENSITIVE_FILE_TAGS.includes(file.tag ?? "") || u.id === file.uploadedById || (u.role !== "STORE_OWNER" && inTeams(u, SENSITIVE_FILE_TEAMS))),
  /** Approve (lock) or unlock the final version of a design: Sumanth ("Approves final designs"), and HQ as admin. */
  approveDesign: (u: AccessSubject, s: StoreRef) =>
    u.role === "SUPER_ADMIN" || (u.role !== "STORE_OWNER" && canViewStore(u, s) && inTeams(u, [DESIGN_APPROVER])),
  /** Log a snag: anyone who can see the store (owner, staff, HQ). */
  raiseSnag: (u: AccessSubject, s: StoreRef) => canViewStore(u, s),
  /** Fix a snag (upload the "after" photo or video): its responsible person, the department it is
   * assigned to, the store owner, the person who logged it, and HQ. */
  fixSnag: (u: AccessSubject & { id: string }, s: StoreRef, snag: { team: string; raisedById: string; assigneeId?: string | null }) =>
    u.role === "SUPER_ADMIN" ||
    (canViewStore(u, s) &&
      (u.id === snag.raisedById || (!!snag.assigneeId && u.id === snag.assigneeId) || (u.role === "STORE_OWNER" ? s.ownerId === u.id : inTeams(u, [snag.team])))),
  /** Close a snag after seeing the fix (or send it back). Decided 14 Dec 2026: Manju ("Closes
   * snags"), and HQ as admin (before: the person who logged it, RK or HQ). */
  closeSnag: (u: AccessSubject & { id: string }, s: StoreRef) => u.role === "SUPER_ADMIN" || (u.role !== "STORE_OWNER" && canViewStore(u, s) && inTeams(u, [SNAG_CLOSER])),
  /** Choose or change a snag's responsible person: whoever can assign steps, the person who logged it, HQ. */
  assignSnag: (u: AccessSubject & { id: string }, s: StoreRef, snag: { raisedById: string }) =>
    u.role === "SUPER_ADMIN" ||
    (canViewStore(u, s) && (u.id === snag.raisedById || (u.role === "REGIONAL_MANAGER" || (u.role === "TEAM_MEMBER" && inTeams(u, [STORE_CREATOR]))))),
  /** Post daily site photos for a step: Manju ("Posts daily site photos"), the step's department, HQ. */
  postSitePhotos: (u: AccessSubject, s: StoreRef, step: StepRef) =>
    u.role === "SUPER_ADMIN" ||
    (canViewStore(u, s) && ((u.role !== "STORE_OWNER" && inTeams(u, [SITE_PHOTOS])) || can.editModule(u, s, step))),
  /** Record something after approval (e.g. HO releases the advance, the APX PO number). */
  recordAfterApproval: (u: AccessSubject, s: StoreRef, teams: readonly string[]) =>
    u.role === "SUPER_ADMIN" || (u.role !== "STORE_OWNER" && canViewStore(u, s) && inTeams(u, teams)),
  comment: (u: AccessSubject, s: StoreRef) => canViewStore(u, s),
  /** Send a reminder to whoever a step is pending with (23 Dec 2026): HQ, the regional manager, Boss
   * + CEO, RK and the store creators (Manju), for the stores they see. */
  sendReminder: (u: AccessSubject, s: StoreRef) =>
    u.role === "SUPER_ADMIN" || (u.role !== "STORE_OWNER" && canViewStore(u, s) && (u.role === "REGIONAL_MANAGER" || inTeams(u, ["LEADERSHIP", "RK", STORE_CREATOR]))),
  overrideStatus: (u: AccessSubject) => u.role === "SUPER_ADMIN",
  /** Add a store that is already part-way through the launch, with the steps done before the tracker. */
  addStorePartWay: (u: AccessSubject) => u.role === "SUPER_ADMIN",
  assignStores: (u: AccessSubject) => u.role === "SUPER_ADMIN",
  manageUsers: (u: AccessSubject) => u.role === "SUPER_ADMIN",
  manageTemplates: (u: AccessSubject) => u.role === "SUPER_ADMIN",
  viewDashboard: (u: AccessSubject) => u.role !== "STORE_OWNER",
  viewReports: (u: AccessSubject) => u.role !== "STORE_OWNER",
};
