import type { PendingFrom } from "@/lib/responsibility";

/** Who a reminder would go to (without the sender) and what it is about, for the Send reminder button. */
export function reminderFor(pf: PendingFrom | null | undefined, senderId: string, stepLabel: string): { to: string[]; what: string } | null {
  if (!pf) return null;
  const to = pf.ids.flatMap((id, i) => (id === senderId ? [] : [pf.names[i]]));
  const what = pf.stage === "approval" ? `${pf.team} approval of ${stepLabel}` : pf.stage === "record" ? `${pf.note} (${stepLabel})` : pf.stage === "earlier" ? `${pf.viaStep}, which ${stepLabel} is waiting for` : stepLabel;
  return { to, what };
}
