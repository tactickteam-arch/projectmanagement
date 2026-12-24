import { Clock, Hourglass, UserRound } from "lucide-react";
import { formatDate } from "@/lib/format";
import { joinNames, type PendingFrom } from "@/lib/responsibility";
import type { Tat } from "@/lib/tat";
import { cn } from "@/lib/utils";

/** "Pending from: Suresh Babu" — who the step is with now, and what they have to do. */
export function PendingFromText({ p, className, compact }: { p: PendingFrom | null; className?: string; compact?: boolean }) {
  if (!p) return <span className={cn("text-muted-foreground", className)}>—</span>;
  // Nobody responsible for the step (or for the earlier step it waits for).
  const unassigned = !p.names.length && (p.stage === "work" || p.note === "not assigned yet");
  const who = p.names.length ? joinNames(p.names, compact ? 2 : 3) : unassigned ? "Not assigned" : p.team || "—";
  const what = p.stage === "approval" ? `${p.team} approval` : p.stage === "record" ? p.note : p.stage === "earlier" ? `on ${p.viaStep}` : p.names.length ? p.note : p.team;
  return (
    <span className={cn("inline-flex flex-col", className)}>
      <span className={cn("font-medium", unassigned && "text-amber-800")}>{who}</span>
      {what && (
        <span className="text-xs text-muted-foreground">
          {what}
          {p.since && p.stage !== "earlier" ? ` · since ${formatDate(p.since)}` : ""}
        </span>
      )}
    </span>
  );
}

/** TAT: final days for a completed step, days so far for an open one, "Not Started" otherwise. */
export function TatText({ tat, label, className }: { tat: Tat; label: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap tabular-nums",
        tat.kind === "completed" && "font-medium text-emerald-800",
        tat.kind === "running" && "text-sky-800",
        tat.kind === "not_started" && "text-muted-foreground",
        tat.kind === "unknown" && "text-amber-800",
        tat.kind === "before_tracker" && "text-muted-foreground",
        className,
      )}
      title={
        tat.kind === "completed"
          ? `${formatDate(tat.start)} → ${formatDate(tat.end)}`
          : tat.kind === "running"
            ? `Started ${formatDate(tat.start)}`
            : tat.kind === "before_tracker"
              ? "Done before the store was added to the tracker, so it has no TAT"
              : undefined
      }
    >
      {tat.kind === "completed" ? <Clock className="size-3" aria-hidden /> : tat.kind === "running" ? <Hourglass className="size-3" aria-hidden /> : null}
      {label}
    </span>
  );
}

/**
 * "from token advance (12 Dec 2026)": the step's TAT is counted from the token advance (14 Dec 2026 rule);
 * "from joining the tracker (24 Dec 2026)": from the day a store added part-way joined (24 Dec 2026 rule).
 */
export function TatFrom({ fromToken, fromJoin = false, start, className }: { fromToken: boolean; fromJoin?: boolean; start: string | null; className?: string }) {
  if ((!fromToken && !fromJoin) || !start) return null;
  return (
    <span className={cn("block text-xs whitespace-nowrap text-muted-foreground", className)}>
      {fromJoin ? "from joining the tracker" : "from token advance"} ({formatDate(start)})
    </span>
  );
}

/** One line for step cards: responsible person · TAT. */
export function ResponsibleLine({ name, tat, tatLabel, pending, className }: { name: string | null; tat: Tat; tatLabel: string; pending?: PendingFrom | null; className?: string }) {
  const elsewhere = pending && pending.stage !== "work" && pending.names.length ? pending : null;
  return (
    <span className={cn("flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground", className)}>
      <span className={cn("inline-flex items-center gap-1", !name && "text-amber-800")}>
        <UserRound className="size-3" aria-hidden />
        {name ?? "Not assigned"}
      </span>
      {tat.kind !== "not_started" && (
        <span>
          TAT <TatText tat={tat} label={tatLabel} />
        </span>
      )}
      {elsewhere && (
        <span className="text-amber-900">
          Pending from {joinNames(elsewhere.names, 2)}
          {elsewhere.stage === "approval" ? " (approval)" : elsewhere.stage === "record" ? ` (${elsewhere.note})` : ""}
        </span>
      )}
    </span>
  );
}

/** Start, due and completion dates stacked in one table cell (keeps the tracking tables laptop-wide). */
export function StepDates({ start, due, completed, daysLate }: { start: string | null; due: string | null; completed: string | null; daysLate: number | null }) {
  return (
    <dl className="grid grid-cols-[auto_auto] gap-x-2 gap-y-0.5 whitespace-nowrap">
      <dt className="text-xs leading-5 text-muted-foreground">Start</dt>
      <dd>{formatDate(start)}</dd>
      <dt className="text-xs leading-5 text-muted-foreground">Due</dt>
      <dd>{formatDate(due)}</dd>
      <dt className="text-xs leading-5 text-muted-foreground">Completed</dt>
      <dd>
        {formatDate(completed)}
        {completed && daysLate !== null && daysLate > 0 && (
          <span className="ml-1 text-xs text-red-700">
            ({daysLate} day{daysLate === 1 ? "" : "s"} late)
          </span>
        )}
      </dd>
    </dl>
  );
}
