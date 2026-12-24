import { daysBetween, parseDateOnly } from "@/lib/dates";
import type { TrackedStep } from "@/lib/step-tracking";
import { departmentsOf, STORE_OWNER_TEAM, teamLabel } from "@/lib/teams";
import { getModuleDefinition, STAGE_COLUMNS } from "@/modules";

/**
 * Numbers behind the store completion report (asked for on 23 Dec 2026: "a well-designed PDF per
 * launched store, with charts: the stages, on time against delayed, and which department caused the
 * delay"). Pure, so it is tested without a database.
 *
 * Which department caused a delay: each late step counts against the departments that fill it in,
 * but only for the days it added itself. Days it could not start because an earlier step finished
 * late are left with that earlier step, so a late step at the start of the chain is not blamed on
 * every department after it.
 */

export interface CompletionStepInput
  extends Pick<TrackedStep, "moduleType" | "code" | "displayName" | "done" | "tat" | "plannedStart" | "plannedEnd" | "actualStart" | "completedOn" | "daysLate" | "overdue" | "tatDays" | "plannedDays" | "responsible" | "teams"> {
  /** Team keys that fill in the step (the store owner included). */
  editTeams: readonly string[];
  /** TAT counted from the day a store added part-way joined the tracker, and that day. */
  tatFromJoin?: boolean;
  tatStart?: string | null;
}

export interface CompletionStage {
  key: string;
  label: string;
  title: string;
  total: number;
  done: number;
  late: number;
  /** YYYY-MM-DD span of the plan, and of the work (end = last completion, or null while open). */
  planned: { start: string; end: string } | null;
  actual: { start: string; end: string | null } | null;
  /** Every step of the stage was done before the store was added to the tracker. */
  beforeTracker: boolean;
}

export interface DeptDelay {
  label: string;
  /** Late steps that added days themselves. */
  steps: number;
  /** Days they added. */
  days: number;
}

export interface CompletionData {
  total: number;
  done: number;
  onTime: number;
  late: number;
  /** Done before the tracker: neither on time nor late. */
  beforeTracker: number;
  /** Still open: late so far, and the rest. */
  openLate: number;
  open: number;
  /** Average TAT of the steps completed in the tracker, in days. */
  avgTat: number | null;
  /** Days from Day 0 (keys) to the launch, or to today while it is open. */
  keysToLaunch: number | null;
  /** Launch (or today) against the target: positive = late. */
  launchSlip: number | null;
  stages: CompletionStage[];
  deptDelays: DeptDelay[];
  /** The latest late steps first, with the days each one added itself. */
  worst: { code: string; name: string; daysLate: number; ownDays: number; teams: string }[];
}

const min = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort()[0] ?? null;
const max = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort().at(-1) ?? null;
const days = (a: string, b: string) => daysBetween(parseDateOnly(a), parseDateOnly(b));

/** Days a late step added itself: its days late, less the days an earlier step kept it from starting. */
export function ownDelay(step: CompletionStepInput, all: readonly CompletionStepInput[], today: string): number {
  const late = step.daysLate ?? 0;
  if (late <= 0 || !step.plannedEnd) return 0;
  const byType = new Map(all.map((s) => [s.moduleType, s]));
  const before = (getModuleDefinition(step.moduleType)?.requires ?? []).map((t) => byType.get(t)).filter((s): s is CompletionStepInput => !!s);
  // When the earlier steps were finished (still open = today), against when this step was meant to start.
  const ready = max(before.map((s) => (s.done ? (s.completedOn ?? null) : today)));
  const inherited = ready && step.plannedStart ? Math.max(0, days(step.plannedStart, ready)) : 0;
  return Math.max(0, late - inherited);
}

export function completionData(
  steps: readonly CompletionStepInput[],
  store: { keyHandoverDate: string | null; targetLaunchDate: string | null; actualLaunchDate: string | null },
  today: string,
): CompletionData {
  const inTracker = steps.filter((s) => s.tat.kind !== "before_tracker");
  const completed = inTracker.filter((s) => s.tat.kind === "completed" || (s.done && s.completedOn));
  const late = completed.filter((s) => (s.daysLate ?? 0) > 0);
  const tats = completed.map((s) => s.tatDays).filter((d): d is number => d !== null);
  const end = store.actualLaunchDate ?? today;

  const stages: CompletionStage[] = STAGE_COLUMNS.map((c) => {
    const ss = steps.filter((s) => c.types.includes(s.moduleType));
    const pStart = min(ss.map((s) => s.plannedStart));
    const pEnd = max(ss.map((s) => s.plannedEnd));
    const aStart = min(ss.map((s) => s.actualStart ?? (s.tat.kind === "completed" ? s.tat.start : null)));
    const allDone = ss.length > 0 && ss.every((s) => s.done);
    const aEnd = allDone ? max(ss.map((s) => s.completedOn)) : null;
    return {
      key: c.key,
      label: c.label,
      title: c.title,
      total: ss.length,
      done: ss.filter((s) => s.done).length,
      late: ss.filter((s) => (s.daysLate ?? 0) > 0).length,
      planned: pStart && pEnd ? { start: pStart, end: pEnd } : null,
      actual: aStart ? { start: aStart, end: aEnd } : allDone && aEnd ? { start: aEnd, end: aEnd } : null,
      beforeTracker: ss.length > 0 && ss.every((s) => s.tat.kind === "before_tracker"),
    };
  }).filter((st) => st.total > 0);

  const dept = new Map<string, DeptDelay>();
  const worst: CompletionData["worst"] = [];
  for (const s of inTracker) {
    if ((s.daysLate ?? 0) <= 0) continue;
    const own = ownDelay(s, steps, today);
    worst.push({ code: s.code, name: s.displayName, daysLate: s.daysLate ?? 0, ownDays: own, teams: s.teams });
    if (own <= 0) continue;
    const owners = [...departmentsOf(s.editTeams.filter((t) => t !== STORE_OWNER_TEAM)), ...(s.editTeams.includes(STORE_OWNER_TEAM) ? [STORE_OWNER_TEAM] : [])];
    for (const t of owners.length ? owners : ["HQ"]) {
      const label = t === "HQ" ? "HQ" : teamLabel(t);
      const d = dept.get(label) ?? { label, steps: 0, days: 0 };
      d.steps++;
      d.days += own;
      dept.set(label, d);
    }
  }

  return {
    total: steps.length,
    done: steps.filter((s) => s.done).length,
    onTime: completed.length - late.length,
    late: late.length,
    beforeTracker: steps.length - inTracker.length,
    openLate: inTracker.filter((s) => !s.done && s.overdue).length,
    open: inTracker.filter((s) => !s.done).length,
    avgTat: tats.length ? Math.round((tats.reduce((a, b) => a + b, 0) / tats.length) * 10) / 10 : null,
    keysToLaunch: store.keyHandoverDate ? days(store.keyHandoverDate, end) : null,
    launchSlip: store.targetLaunchDate ? days(store.targetLaunchDate, end) : null,
    stages,
    deptDelays: [...dept.values()].sort((a, b) => b.days - a.days || b.steps - a.steps || a.label.localeCompare(b.label)),
    worst: worst.sort((a, b) => b.ownDays - a.ownDays || b.daysLate - a.daysLate).slice(0, 8),
  };
}
