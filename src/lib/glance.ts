import type { ApprovalStatus, ModuleStatus, OverallStatus } from "@/generated/prisma/enums";
import { daysBetween } from "@/lib/dates";
import { joinNames, type PendingFrom } from "@/lib/responsibility";
import { daysOverdue, isDone, stepRagDetail, worstRag, type Rag, type RagReason } from "@/lib/status";
import { moduleOrder, STAGE_COLUMNS } from "@/modules";

/**
 * "One look and you see where each store is" (asked for on 14 Dec 2026). Built only from the app's
 * existing rules: the weekly RAG colour of every step (status.ts stepRag, slide 11), who a step is
 * pending from (responsibility.ts) and the overall status set by HQ (On Hold / Dropped).
 *   Red    — a step is late or blocked          → "late 3 days", "blocked"
 *   Amber  — due within 3 days, late to start, or waiting for an approval / HO's payment
 *   Green  — on track
 *   Done   — soft launched
 * The current step is the one behind the colour: the most overdue red step, else the amber step due
 * first, else the first open step that can be worked on now.
 */

export interface GlanceStepInput {
  moduleType: string;
  code: string;
  displayName: string;
  status: ModuleStatus;
  approvalStatus: ApprovalStatus;
  details?: unknown;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  /** An earlier step is not done yet (as in the weekly RAG). */
  waiting: boolean;
  pendingFrom: PendingFrom | null;
}

export type GlanceState = "RED" | "AMBER" | "GREEN" | "DONE" | "ON_HOLD" | "DROPPED";

export const GLANCE_LABELS: Record<GlanceState, string> = { RED: "Red", AMBER: "Amber", GREEN: "Green", DONE: "Done", ON_HOLD: "On hold", DROPPED: "Dropped" };

export interface GlanceStep {
  moduleType: string;
  code: string;
  name: string;
}

export interface GlanceDot extends GlanceStep {
  done: boolean;
  current: boolean;
  /** Dashboard grid column (SOP stage) the step belongs to; the strip leaves a gap between stages. */
  stage: string;
}

export interface StoreGlance {
  state: GlanceState;
  /** Plain words: "late 3 days", "due in 2 days", "waiting for approval", "on track", "launched". */
  stateText: string;
  /** Every step of the flow in SOP order: ● done, ○ to do. */
  dots: GlanceDot[];
  doneCount: number;
  total: number;
  current: GlanceStep | null;
  /** Who it is waiting on: the people it is pending from, "Not assigned", or the team. */
  waitingOn: string | null;
  /** What they have to do, e.g. "in progress", "Boss + CEO approval", "Token advance payment". */
  waitingNote: string | null;
  /** The next open step after the current one, in SOP order. */
  next: GlanceStep | null;
  /** Other red (late or blocked) steps besides the current one. */
  otherLate: number;
  /** YYYY-MM-DD: the soft launch date once launched, else the target. */
  launchDate: string | null;
  launched: boolean;
  /** Lower = more urgent (red, most days late first … dropped last). */
  urgency: number;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** One step's colour and its reason in words (the store page, My tasks). */
export function stepGlance(step: GlanceStepInput, today: Date): { rag: Rag | null; reason: RagReason; text: string; daysLate: number } {
  const { rag, reason } = stepRagDetail(step, step.waiting, today);
  const late = daysOverdue(step.plannedEnd, step.status, today);
  return { rag, reason, daysLate: late, text: reasonText(reason, step, late, today) };
}

function reasonText(reason: RagReason, s: GlanceStepInput, late: number, today: Date): string {
  switch (reason) {
    case "done":
      return "done";
    case "blocked":
      return late > 0 ? `blocked, late ${plural(late, "day")}` : "blocked";
    case "late":
      return `late ${plural(late, "day")}`;
    case "late-waiting":
      return `held up by ${s.pendingFrom?.viaStep ?? "an earlier step"}`;
    case "awaiting":
      return s.approvalStatus === "PENDING" ? "waiting for approval" : `waiting for ${(s.pendingFrom?.stage === "record" ? s.pendingFrom.note : "a record").toLowerCase()}`;
    case "due-soon": {
      const n = s.plannedEnd ? daysBetween(today, s.plannedEnd) : 0;
      return n <= 0 ? "due today" : n === 1 ? "due tomorrow" : `due in ${n} days`;
    }
    case "late-start":
      return "late to start";
    case "not-reached":
      return "not started";
    default:
      return "on track";
  }
}

const RANK: Record<GlanceState, number> = { RED: 0, AMBER: 1, GREEN: 2, ON_HOLD: 3, DONE: 4, DROPPED: 5 };

export function storeGlance(
  store: { overallStatus: OverallStatus | null; actualLaunchDate: string | null; targetLaunchDate: string | null },
  steps: readonly GlanceStepInput[],
  today: Date,
): StoreGlance {
  const rated = [...steps].sort((a, b) => moduleOrder(a.moduleType) - moduleOrder(b.moduleType)).map((s) => ({ s, done: isDone(s), ...stepGlance(s, today) }));
  const open = rated.filter((r) => !r.done);
  const launched = store.overallStatus === "LAUNCHED" || store.actualLaunchDate !== null;
  const manual = store.overallStatus === "ON_HOLD" || store.overallStatus === "DROPPED";
  const red = rated.filter((r) => r.rag === "R");
  const amber = rated.filter((r) => r.rag === "A");
  const dueTime = (r: (typeof rated)[number]) => r.s.plannedEnd?.getTime() ?? Number.POSITIVE_INFINITY;

  let focus: (typeof rated)[number] | null = null;
  if (!launched) {
    // Array sort is stable: ties stay in SOP order.
    if (!manual && red.length) focus = [...red].sort((a, b) => b.daysLate - a.daysLate)[0];
    else if (!manual && amber.length) focus = [...amber].sort((a, b) => dueTime(a) - dueTime(b))[0];
    else focus = open.find((r) => !r.s.waiting) ?? open[0] ?? null;
  }

  const rag = worstRag(rated.map((r) => r.rag));
  const state: GlanceState = launched ? "DONE" : store.overallStatus === "ON_HOLD" ? "ON_HOLD" : store.overallStatus === "DROPPED" ? "DROPPED" : rag === "R" ? "RED" : rag === "A" ? "AMBER" : "GREEN";
  const stateText =
    state === "DONE" ? "launched" : state === "ON_HOLD" ? "on hold (set by HQ)" : state === "DROPPED" ? "dropped (set by HQ)" : state === "GREEN" ? "on track" : (focus?.text ?? "on track");

  const pf = !manual && focus ? focus.s.pendingFrom : null;
  const waitingOn = pf ? (pf.names.length ? joinNames(pf.names, 2) : pf.stage === "work" ? "Not assigned" : pf.team || null) : null;
  const waitingNote = pf
    ? pf.stage === "approval"
      ? `${pf.team} approval`
      : pf.stage === "record"
        ? pf.note
        : pf.stage === "earlier"
          ? `on ${pf.viaStep}`
          : pf.names.length
            ? pf.note
            : pf.team || "HQ to assign"
    : null;

  const stageOf = (t: string) => STAGE_COLUMNS.find((c) => c.types.includes(t))?.key ?? "";
  const ref = (r: (typeof rated)[number]): GlanceStep => ({ moduleType: r.s.moduleType, code: r.s.code, name: r.s.displayName });
  const focusOrder = focus ? moduleOrder(focus.s.moduleType) : -1;
  const next = focus ? (open.find((r) => r !== focus && moduleOrder(r.s.moduleType) > focusOrder) ?? null) : null;
  const secondary = state === "RED" ? 9999 - Math.min(9999, focus?.daysLate ?? 0) : state === "AMBER" && focus?.s.plannedEnd ? Math.max(0, Math.min(9999, daysBetween(today, focus.s.plannedEnd))) : 0;

  return {
    state,
    stateText,
    dots: rated.map((r) => ({ ...ref(r), done: r.done, current: focus !== null && r === focus, stage: stageOf(r.s.moduleType) })),
    doneCount: rated.filter((r) => r.done).length,
    total: rated.length,
    current: focus ? ref(focus) : null,
    waitingOn,
    waitingNote,
    next: next ? ref(next) : null,
    otherLate: manual || launched ? 0 : red.filter((r) => r !== focus).length,
    launchDate: launched ? store.actualLaunchDate : store.targetLaunchDate,
    launched,
    urgency: RANK[state] * 10000 + secondary,
  };
}
