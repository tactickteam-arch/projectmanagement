import type { PendingFrom } from "@/lib/responsibility";

/** Who a reminder would go to (without the sender) and what it is about, for the Send reminder button. */
export function reminderFor(pf: PendingFrom | null | undefined, senderId: string, stepLabel: string): { to: string[]; what: string } | null {
  if (!pf) return null;
  const to = pf.ids.flatMap((id, i) => (id === senderId ? [] : [pf.names[i]]));
  const what = pf.stage === "approval" ? `${pf.team} approval of ${stepLabel}` : pf.stage === "record" ? `${pf.note} (${stepLabel})` : pf.stage === "earlier" ? `${pf.viaStep}, which ${stepLabel} is waiting for` : stepLabel;
  return { to, what };
}

/** The alert a reminder sends, e.g. "Reminder from Manju: Demo Store (SGM-KA-BLR-0001) is waiting on you
 * for 5 Key handover (RK approval). It is 2 days late. Note: "…"". */
export function reminderMessage(r: { sender: string; storeName: string; storeCode: string; stepLabel: string; what: string; daysLate: number; note?: string }): string {
  const late = r.daysLate > 0 ? ` It is ${r.daysLate} day${r.daysLate === 1 ? "" : "s"} late.` : "";
  return `Reminder from ${r.sender}: ${r.storeName} (${r.storeCode}) is waiting on you for ${r.stepLabel} (${r.what}).${late}${r.note ? ` Note: "${r.note}"` : ""}`;
}
