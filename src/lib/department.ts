import type { ModuleStatus } from "@/generated/prisma/enums";
import type { GlanceState } from "@/lib/glance";
import type { PendingFrom } from "@/lib/responsibility";
import { isTeamKey, TEAM_KEYS, TEAMS } from "@/lib/teams";

/**
 * Department view (asked for on 23 Dec 2026): pick a department and see, for every store, where its
 * steps are and where it is late. A step belongs to a department when the department fills it in,
 * approves it, or records something after the approval (e.g. HO pays the token advance). A delay
 * belongs to the department the late step is pending with now, never to a department that is
 * only waiting for an earlier step.
 */

export interface BoardStep {
  moduleType: string;
  code: string;
  name: string;
  /** Department keys involved in the step (fill in, approve, record). */
  teams: string[];
  done: boolean;
  status: ModuleStatus;
  /** Past its due date and not done. */
  overdue: boolean;
  /** Days past the due date (0 when not late). */
  daysLate: number;
  /** YYYY-MM-DD */
  plannedEnd: string | null;
  /** Where the step is held now; null once done. */
  pendingStage: PendingFrom["stage"] | null;
  /** Department keys it is pending with now ([] once done, or when nobody is found). */
  pendingTeams: string[];
  /** For pendingStage "earlier": the earlier step it waits for, e.g. "6·2 Furniture". */
  viaStep: string | null;
}

export type DeptStepState = "done" | "late" | "now" | "waiting";

export interface DeptStep extends BoardStep {
  state: DeptStepState;
}

export interface DeptView {
  dept: string;
  label: string;
  steps: DeptStep[];
  done: number;
  total: number;
  /** Late steps of this department (any reason). */
  late: number;
  /** Late steps pending with this department now: the delays it causes. */
  lateWithThem: number;
  /** Open steps this department can act on now. */
  withThemNow: number;
  /** Days the worst late step is late. */
  maxLate: number;
  /** The step to show: the latest step pending with them, else any late step, else the first open one. */
  focus: DeptStep | null;
  /** Lower = more urgent. */
  urgency: number;
}

export function isDepartment(key: string | null | undefined): key is keyof typeof TEAMS {
  return !!key && isTeamKey(key);
}

export const DEPARTMENT_OPTIONS = TEAM_KEYS.map((k) => ({ value: k, label: TEAMS[k] }));

/** Whether the step is with the department now (its own work, approval or record — not an earlier step). */
const withThem = (s: BoardStep, dept: string) => !s.done && s.pendingStage !== "earlier" && s.pendingTeams.includes(dept);

export function stepStateFor(s: BoardStep, dept: string): DeptStepState {
  if (s.done) return "done";
  if (s.overdue) return "late";
  return withThem(s, dept) ? "now" : "waiting";
}

/** One store through one department's eyes; null when no step of the store involves the department. */
export function departmentView(steps: readonly BoardStep[], dept: string): DeptView | null {
  const mine = steps.filter((s) => s.teams.includes(dept)).map((s) => ({ ...s, state: stepStateFor(s, dept) }));
  if (!mine.length) return null;
  const late = mine.filter((s) => s.state === "late");
  const lateWithThem = late.filter((s) => withThem(s, dept));
  const now = mine.filter((s) => withThem(s, dept));
  const byLate = (a: DeptStep, b: DeptStep) => b.daysLate - a.daysLate;
  const focus = [...lateWithThem].sort(byLate)[0] ?? [...late].sort(byLate)[0] ?? now[0] ?? mine.find((s) => s.state !== "done") ?? null;
  const done = mine.filter((s) => s.state === "done").length;
  const maxLate = late.reduce((m, s) => Math.max(m, s.daysLate), 0);
  // Late with them first (worst first), then late elsewhere, then work waiting with them, then the rest; finished last.
  const urgency = lateWithThem.length ? 10000 - Math.min(9999, maxLate) : late.length ? 20000 - Math.min(9999, maxLate) : now.length ? 30000 : done === mine.length ? 50000 : 40000;
  return { dept, label: TEAMS[dept as keyof typeof TEAMS] ?? dept, steps: mine, done, total: mine.length, late: late.length, lateWithThem: lateWithThem.length, withThemNow: now.length, maxLate, focus, urgency };
}

export interface DeptDelay {
  dept: string;
  label: string;
  /** Late steps pending with the department now. */
  late: number;
  /** Stores with at least one of them. */
  stores: number;
  /** Days the worst one is late. */
  maxLate: number;
}

/** Which departments hold the late steps right now, most late steps first. */
export function delaysByDepartment(stores: readonly { steps: readonly BoardStep[] }[]): DeptDelay[] {
  const map = new Map<string, { late: number; stores: Set<number>; maxLate: number }>();
  stores.forEach((st, i) => {
    for (const s of st.steps) {
      if (!s.overdue || s.done || s.pendingStage === "earlier") continue;
      for (const d of new Set(s.pendingTeams)) {
        if (!isTeamKey(d)) continue;
        const e = map.get(d) ?? { late: 0, stores: new Set<number>(), maxLate: 0 };
        e.late++;
        e.stores.add(i);
        e.maxLate = Math.max(e.maxLate, s.daysLate);
        map.set(d, e);
      }
    }
  });
  return [...map.entries()]
    .map(([dept, e]) => ({ dept, label: TEAMS[dept as keyof typeof TEAMS], late: e.late, stores: e.stores.size, maxLate: e.maxLate }))
    .sort((a, b) => b.late - a.late || b.maxLate - a.maxLate || a.label.localeCompare(b.label));
}

/** Board status chips in the URL (?board=red) and the at-a-glance state each one shows. */
export const BOARD_STATE = { red: "RED", amber: "AMBER", green: "GREEN", done: "DONE", hold: "ON_HOLD", dropped: "DROPPED" } as const satisfies Record<string, GlanceState>;
export type BoardKey = keyof typeof BOARD_STATE;
export const isBoardKey = (k: string | null | undefined): k is BoardKey => !!k && k in BOARD_STATE;

/**
 * The stores the board shows, in its order (the dashboard and its Excel / PDF export use the same
 * rule): the status chip first, then the department. With a department picked, stores without any of
 * its steps drop out, and the most urgent sort puts the stores most late with that department first.
 */
export function boardView<T extends { id: string; storeCode: string; glance: { state: GlanceState; urgency: number }; steps: readonly BoardStep[] }>(
  list: readonly T[],
  opts: { board?: string | null; dept?: string | null; sortByDept?: boolean },
): { stores: T[]; views: Map<string, DeptView> | null } {
  let stores = isBoardKey(opts.board) ? list.filter((s) => s.glance.state === BOARD_STATE[opts.board as BoardKey]) : [...list];
  if (!isDepartment(opts.dept)) return { stores, views: null };
  const views = new Map<string, DeptView>();
  for (const s of stores) {
    const v = departmentView(s.steps, opts.dept);
    if (v) views.set(s.id, v);
  }
  stores = stores.filter((s) => views.has(s.id));
  if (opts.sortByDept) {
    const u = (s: T) => (views.get(s.id) as DeptView).urgency;
    stores.sort((a, b) => u(a) - u(b) || a.glance.urgency - b.glance.urgency || a.storeCode.localeCompare(b.storeCode));
  }
  return { stores, views };
}
