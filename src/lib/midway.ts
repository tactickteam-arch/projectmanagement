/**
 * Adding a store that is already part-way through the launch (asked for in the 23 Dec 2026 meeting:
 * Sangeetha's running stores join the tracker at their current stage). HQ ticks the steps already
 * done before the tracker; they are saved as done without approvals, and the rest of the flow
 * continues normally.
 *
 * Pure rules (no database), shared by the Add store form and the server:
 *   - a step can only be done if every step it needs is done (its `requires` and `completeAfter`),
 *   - the soft launch cannot be marked done here (a launched store is not added to the tracker),
 *   - dates the app relies on are required: the token advance payment date (later steps count their
 *     TAT from it), the keys date (Day 0, which schedules the store setup) and the T-7 work completion
 *     dates (checked against the keys),
 *   - no date may be in the future, and the keys cannot come before the token advance payment.
 */

export interface MidwayStep {
  moduleType: string;
  /** Steps that must be done before this one may start or be completed. */
  needs: readonly string[];
}

/** Step types with the date asked when they are ticked, and whether it is required. */
export const MIDWAY_DATES: Readonly<Record<string, { label: string; required: true }>> = {
  TOKEN_ADVANCE: { label: "Token advance paid on", required: true },
  KEY_HANDOVER: { label: "Keys received on (Day 0)", required: true },
  SIGN_BOARD: { label: "Sign board done on", required: true },
  MATERIAL_ORDERING: { label: "Materials ordered on", required: true },
};

/** The steps a store cannot be added past. */
export const MIDWAY_EXCLUDED: readonly string[] = ["SOFT_LAUNCH"];

/** The selection with every step each ticked step needs, transitively. */
export function withNeeds(selected: Iterable<string>, steps: readonly MidwayStep[]): Set<string> {
  const byType = new Map(steps.map((s) => [s.moduleType, s]));
  const out = new Set<string>();
  const visit = (t: string) => {
    if (out.has(t) || !byType.has(t)) return;
    out.add(t);
    for (const n of byType.get(t)?.needs ?? []) visit(n);
  };
  for (const t of selected) visit(t);
  return out;
}

/** The selection without `removed` and every step that (transitively) needs it. */
export function withoutDependents(selected: Iterable<string>, removed: string, steps: readonly MidwayStep[]): Set<string> {
  const out = new Set(selected);
  const drop = (t: string) => {
    if (!out.delete(t) && t !== removed) return;
    for (const s of steps) if (s.needs.includes(t) && out.has(s.moduleType)) drop(s.moduleType);
  };
  drop(removed);
  return out;
}

export interface MidwayInput {
  done: readonly { moduleType: string; completedOn: string | null }[];
  /** Expected keys (from the MOU) when the keys are not received yet. */
  expectedKeyDate: string | null;
}

/** Problems with a mid-way selection, as field key → message ("_" for the whole selection). */
export function midwayProblems(input: MidwayInput, steps: readonly MidwayStep[], today: string, names: Readonly<Record<string, string>> = {}): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = (t: string) => names[t] ?? t;
  const known = new Set(steps.map((s) => s.moduleType));
  const done = new Set<string>();
  for (const d of input.done) {
    if (!known.has(d.moduleType) || MIDWAY_EXCLUDED.includes(d.moduleType)) {
      errors._ ??= `${name(d.moduleType)} cannot be marked done when adding a store.`;
      continue;
    }
    if (done.has(d.moduleType)) errors._ ??= `${name(d.moduleType)} is ticked twice.`;
    done.add(d.moduleType);
  }
  for (const t of done) {
    const missing = (steps.find((s) => s.moduleType === t)?.needs ?? []).filter((n) => !done.has(n));
    if (missing.length) errors._ ??= `${name(t)} cannot be done before ${missing.map(name).join(", ")}. Tick ${missing.length === 1 ? "it" : "them"} too.`;
  }
  const dateOf = new Map(input.done.map((d) => [d.moduleType, d.completedOn]));
  for (const [t, v] of dateOf) {
    const rule = MIDWAY_DATES[t];
    if (!v) {
      if (rule?.required) errors[`date.${t}`] = `Enter the date: ${rule.label.toLowerCase()}.`;
    } else if (v > today) errors[`date.${t}`] = `${rule?.label ?? `${name(t)} done on`} cannot be in the future.`;
  }
  const paid = dateOf.get("TOKEN_ADVANCE");
  const keys = dateOf.get("KEY_HANDOVER");
  if (paid && keys && keys < paid) errors["date.KEY_HANDOVER"] = "The keys cannot be received before the token advance was paid.";
  if (input.expectedKeyDate && done.has("KEY_HANDOVER")) errors.expectedKeyDate = "The keys are already received; leave the expected key date empty.";
  return errors;
}
