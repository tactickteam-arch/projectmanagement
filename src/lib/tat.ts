import type { ModuleStatus } from "@/generated/prisma/enums";
import { daysBetween, formatDateOnly, parseDateOnly, todayInIndia } from "@/lib/dates";

/**
 * TAT (turnaround time) of a step, asked for after the 1 Dec 2026 demo:
 *   TAT = completion date − start date, in days (1 Dec → 4 Dec = 3 days; same day = 0 days).
 * Start date = the step's actual start (recorded when work starts). Completion date = its actual end,
 * or the day it was marked Completed when no end date was entered.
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
  | { kind: "unknown"; reason: string };

export interface TatInput {
  status: ModuleStatus;
  /** YYYY-MM-DD */
  actualStart: string | null;
  /** YYYY-MM-DD */
  actualEnd: string | null;
  /** ISO timestamp of the last "Mark Completed". */
  completedAt?: string | null;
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
  const due = safeDate(plannedEnd);
  if (!due) return null;
  if (t.kind === "completed") return Math.max(0, daysBetween(due, parseDateOnly(t.end)));
  const now = safeDate(today) ?? todayInIndia();
  return Math.max(0, daysBetween(due, now));
}
