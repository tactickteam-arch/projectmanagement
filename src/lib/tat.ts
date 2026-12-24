import type { ModuleStatus } from "@/generated/prisma/enums";
import { daysBetween, formatDateOnly, parseDateOnly, todayInIndia } from "@/lib/dates";
import { isDone, type ModuleState } from "@/lib/status";
import { LANDLORD_CHECK, LOCATION_FILING, TOKEN_ADVANCE } from "@/modules";

/**
 * TAT (turnaround time) of a step, asked for after the 1 Dec 2026 demo:
 *   TAT = completion date − start date, in days (1 Dec → 4 Dec = 3 days; same day = 0 days).
 * Start date = the step's actual start (recorded when work starts). Decided 14 Dec 2026: for every
 * step after the token advance, the TAT starts once the token advance is done (the day HO paid it),
 * unless the step started before that. Decided 24 Dec 2026: in a store added part-way, no TAT
 * starts before the day the store joined the tracker (see stepTat). Completion date = its actual end, or the day it was marked
 * Completed when no end date was entered.
 *   Completed (work finished, approved or waiting for approval) → the final TAT.
 *   Started, not completed (in progress, blocked, sent back)      → days elapsed since the start.
 *   Not started                                                    → "Not Started".
 * Always computed from the stored dates, so it follows every change of status or dates.
 */
export type Tat =
  | { kind: "not_started" }
  | { kind: "completed"; days: number; start: string; end: string }
  | { kind: "running"; days: number; start: string }
  /** Started or completed, but a date the TAT needs is missing or the dates are inconsistent. */
  | { kind: "unknown"; reason: string }
  /** Done before the store was added to the tracker (23 Dec 2026): no TAT, it was not tracked here. */
  | { kind: "before_tracker"; end: string | null };

export interface TatInput {
  status: ModuleStatus;
  /** YYYY-MM-DD */
  actualStart: string | null;
  /** YYYY-MM-DD */
  actualEnd: string | null;
  /** ISO timestamp of the last "Mark Completed". */
  completedAt?: string | null;
  /** Marked done when the store was added part-way (see src/lib/midway.ts). */
  beforeTracker?: boolean;
}

/** The step was marked done when its store was added to the tracker part-way. */
export function isBeforeTracker(details: unknown): boolean {
  return !!details && typeof details === "object" && !!(details as { beforeTracker?: unknown }).beforeTracker;
}

/** Done before the tracker and never re-done in it (a step re-done here gets a start date and a real TAT). */
function beforeTrackerTat(i: TatInput): Tat | null {
  if (!i.beforeTracker || i.status !== "COMPLETED" || i.actualStart) return null;
  return { kind: "before_tracker", end: i.actualEnd && DATE_RE.test(i.actualEnd.slice(0, 10)) ? i.actualEnd.slice(0, 10) : null };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function safeDate(v: string | null | undefined): Date | null {
  if (!v || !DATE_RE.test(v.slice(0, 10))) return null;
  try {
    return parseDateOnly(v.slice(0, 10));
  } catch {
    return null;
  }
}

/** `today` as YYYY-MM-DD (India date). */
export function computeTat(i: TatInput, today: string): Tat {
  if (i.status === "NOT_STARTED") return { kind: "not_started" };
  const before = beforeTrackerTat(i);
  if (before) return before;
  const start = safeDate(i.actualStart);
  if (!start) return { kind: "unknown", reason: "Start date missing" };
  const now = safeDate(today) ?? todayInIndia();
  if (i.status === "COMPLETED") {
    const end = safeDate(i.actualEnd) ?? (i.completedAt ? todayInIndia(new Date(i.completedAt)) : null);
    if (!end) return { kind: "unknown", reason: "Completion date missing" };
    const days = daysBetween(start, end);
    if (days < 0) return { kind: "unknown", reason: "Completion date is before the start date" };
    return { kind: "completed", days, start: formatDateOnly(start), end: formatDateOnly(end) };
  }
  const days = daysBetween(start, now);
  if (days < 0) return { kind: "unknown", reason: "Start date is in the future" };
  return { kind: "running", days, start: formatDateOnly(start) };
}

/** Steps up to the token advance keep their own start date. */
const BEFORE_TOKEN: readonly string[] = [LOCATION_FILING, LANDLORD_CHECK, TOKEN_ADVANCE];

/** The day the token advance was done (HO's payment date), once the step is done; else null. */
export function tokenAdvanceDoneOn(modules: readonly ModuleState[]): string | null {
  const t = modules.find((m) => m.moduleType === TOKEN_ADVANCE);
  if (!t || !isDone(t)) return null;
  const paidOn = ((t.details ?? {}) as { payment?: { paidOn?: unknown } }).payment?.paidOn;
  return typeof paidOn === "string" && DATE_RE.test(paidOn.slice(0, 10)) ? paidOn.slice(0, 10) : null;
}

/**
 * Date the step's TAT is counted from: the token advance date for steps after the token advance
 * (once it is done), unless the step started earlier; otherwise the step's actual start.
 */
export function tatStartOf(moduleType: string, actualStart: string | null, tokenDoneOn: string | null): { start: string | null; fromToken: boolean } {
  if (!tokenDoneOn || BEFORE_TOKEN.includes(moduleType)) return { start: actualStart, fromToken: false };
  if (actualStart && actualStart < tokenDoneOn) return { start: actualStart, fromToken: false };
  return { start: tokenDoneOn, fromToken: true };
}

/**
 * The day a store added part-way joined the tracker (India date), read from the steps marked done
 * before the tracker (their marker records when the store was added); null for a store tracked from
 * step 1.
 */
export function joinedTrackerOn(modules: readonly { details: unknown }[]): string | null {
  for (const m of modules) {
    const at = (m.details as { beforeTracker?: { at?: unknown } } | null)?.beforeTracker?.at;
    if (typeof at !== "string") continue;
    const d = new Date(at);
    if (!Number.isNaN(d.getTime())) return formatDateOnly(todayInIndia(d));
  }
  return null;
}

/**
 * TAT of a step of a store, with the token advance rule applied. Decided 24 Dec 2026: in a store
 * added part-way (`joinedOn` set), a step's TAT is counted from no earlier than the day the store
 * joined the tracker, not from the old token payment; a step finished before that day counts as
 * done before the tracker.
 */
export function stepTat(
  i: TatInput & { moduleType: string },
  tokenDoneOn: string | null,
  today: string,
  joinedOn: string | null = null,
): { tat: Tat; start: string | null; fromToken: boolean; fromJoin: boolean } {
  const before = beforeTrackerTat(i);
  if (before) return { tat: before, start: null, fromToken: false, fromJoin: false };
  const from = tatStartOf(i.moduleType, i.actualStart, tokenDoneOn);
  if (joinedOn && DATE_RE.test(joinedOn) && i.status !== "NOT_STARTED") {
    const end = i.status === "COMPLETED" ? safeDate(i.actualEnd) : null;
    if (end && formatDateOnly(end) < joinedOn) return { tat: { kind: "before_tracker", end: formatDateOnly(end) }, start: null, fromToken: false, fromJoin: false };
    if (!from.start || from.start < joinedOn) return { tat: computeTat({ ...i, actualStart: joinedOn }, today), start: joinedOn, fromToken: false, fromJoin: true };
  }
  return { tat: computeTat({ ...i, actualStart: from.start }, today), ...from, fromJoin: false };
}

const plural = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** "3 days", "5 days so far", "Not Started", or what is missing. */
export function tatLabel(t: Tat): string {
  switch (t.kind) {
    case "not_started":
      return "Not Started";
    case "completed":
      return t.days === 0 ? "0 days (same day)" : plural(t.days);
    case "running":
      return `${plural(t.days)} so far`;
    case "unknown":
      return t.reason;
    case "before_tracker":
      return "Done before the tracker";
  }
}

/** Days for reports (completed or elapsed); null when not started or unknown. */
export function tatDays(t: Tat): number | null {
  return t.kind === "completed" || t.kind === "running" ? t.days : null;
}

/** Days between the planned start and end (the time the 13-week chart allows), or null. */
export function plannedDays(plannedStart: string | null, plannedEnd: string | null): number | null {
  const a = safeDate(plannedStart);
  const b = safeDate(plannedEnd);
  return a && b ? daysBetween(a, b) : null;
}

/**
 * Days late against the due date (planned end): for a completed step, completion − due (0 when on
 * time); for an open step, today − due once the due date has passed. Null without a due date.
 */
export function daysLate(t: Tat, plannedEnd: string | null, today: string): number | null {
  if (t.kind === "before_tracker") return null;
  const due = safeDate(plannedEnd);
  if (!due) return null;
  if (t.kind === "completed") return Math.max(0, daysBetween(due, parseDateOnly(t.end)));
  const now = safeDate(today) ?? todayInIndia();
  return Math.max(0, daysBetween(due, now));
}
