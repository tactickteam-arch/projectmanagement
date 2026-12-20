/**
 * Sangeetha teams named in the New Outlet Launch SOP (v2). A user (SuperAdmin, Regional Manager or
 * Team member) can belong to several teams. Teams decide who fills in a step and who approves it
 * (module_templates.edit_teams / approver_team, editable in Settings → Steps & approvals).
 */
export const TEAMS = {
  LEADERSHIP: "Boss + CEO",
  RK: "RK",
  ACCOUNTS: "Accounts",
  HO: "Head office (HO)",
  LEGAL: "Legal",
  TAX: "Tax team",
  STATE_ADMIN: "State Admin",
  ASM: "ASM",
  SALES: "Sales head (SH · SL)",
  BH: "Business head (BH)",
  MARKETING: "Marketing",
  INTERIORS: "Interiors",
  BRAND_MANAGERS: "Brand managers",
  HR: "HR",
  PURCHASE: "Purchase · e-Com (CXO)",
  FINANCE_IT: "Consumer finance · IT · Admin",
} as const;

export type TeamKey = keyof typeof TEAMS;
export const TEAM_KEYS = Object.keys(TEAMS) as TeamKey[];

/** Extra rights kept in a user's teams list. They are not departments: they fill in and approve no step. */
export const PERMISSIONS = {
  STORE_CREATOR: "Can create new stores",
  DESIGN_APPROVER: "Approves final designs (store layout, sign board)",
  SITE_PHOTOS: "Posts daily site photos for every store",
  APX_PO: "Records the APX PO number",
  SNAG_CLOSER: "Closes snags",
} as const;
export type PermissionKey = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];
export function isPermissionKey(k: string): k is PermissionKey {
  return k in PERMISSIONS;
}
/** The user's departments, without extra rights such as "Can create new stores". */
export function departmentsOf(keys: readonly string[]): string[] {
  return keys.filter((k) => !isPermissionKey(k));
}
/** Shown instead of a KYC value to users who may not see it. */
export const HIDDEN_VALUE = "•••• hidden";
/** Who creates a new store in the app: the people HQ marks "Can create new stores" (Manju and RK). */
export const STORE_CREATOR = "STORE_CREATOR";

/** Decided 21 Nov 2026: Sumanth approves and locks the final store layout and sign board design. */
export const DESIGN_APPROVER = "DESIGN_APPROVER";
/** Decided 21 Nov 2026: Manju (and the department doing the work) posts daily site photos. */
export const SITE_PHOTOS = "SITE_PHOTOS";

/** Decided 14 Dec 2026: the APX PO number is recorded by Manju, Mahesh and Shwetha. */
export const APX_PO = "APX_PO";

/** Decided 14 Dec 2026: Manju closes snags (after seeing the fix), with HQ as admin. */
export const SNAG_CLOSER = "SNAG_CLOSER";

/** Pseudo-team used in edit_teams: the store's assigned owner. */
export const STORE_OWNER_TEAM = "STORE_OWNER";

/** Teams that may see a landlord's KYC and bank details (MOU points 31–35). Decided 21 Nov 2026:
 * Accounts only (SOP slide 5 "Accounts verifies commercial terms, KYC"). Others who fill in step 1
 * can enter or replace the values but not read them back. */
export const SENSITIVE_VIEW_TEAMS: readonly string[] = ["ACCOUNTS"];

/** Teams that may also see one KYC field. Decided 14 Dec 2026: Legal sees the landlord's PAN
 * (not the Aadhaar or bank details). */
export const SENSITIVE_FIELD_TEAMS: Readonly<Record<string, readonly string[]>> = { landlordPan: ["LEGAL"] };

/** Files that may hold the landlord's KYC and bank details: the MOU copy (step 1, point 36) and the
 * signed MOU (step 3). Decided 20 Dec 2026 (maintenance finding F5): opened only by Accounts, who
 * verify KYC, and Legal, who execute the MOU, plus the person who uploaded the file. Everyone else
 * who can see the store (HQ included, as with KYC values) sees that the file exists, not the file. */
export const SENSITIVE_FILE_TAGS: readonly string[] = ["mou_copy", "signed_mou"];
export const SENSITIVE_FILE_TEAMS: readonly string[] = ["ACCOUNTS", "LEGAL"];


export function isTeamKey(k: string): k is TeamKey {
  return k in TEAMS;
}

export function teamLabel(k: string): string {
  if (k === STORE_OWNER_TEAM) return "Store owner";
  if (isPermissionKey(k)) return PERMISSIONS[k];
  return isTeamKey(k) ? TEAMS[k] : k;
}

export function teamsLabel(keys: readonly string[]): string {
  return keys.filter((k) => !isPermissionKey(k)).map(teamLabel).join(", ");
}

/** Who a list of teams means, permissions included: 'Accounts, people marked "Closes snags"'. */
export function whoLabel(keys: readonly string[]): string {
  const perms = keys.filter(isPermissionKey).map((k) => `people marked "${PERMISSIONS[k]}"`);
  return [teamsLabel(keys), ...perms].filter(Boolean).join(", ");
}
