import { UserX } from "lucide-react";
import Link from "next/link";
import { ExportButtons } from "./export-buttons";
import { Card } from "@/components/ui/card";
import type { StoreDetail } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { AssigneeSelect } from "./assignee-select";
import { OverdueBadge } from "./status-badge";
import { PendingFromText, StepDates, TatFrom, TatText } from "./tracking-bits";

/**
 * Activity tracking for one store (asked for after the 1 Dec 2026 demo): every step with its
 * responsible person, who it is pending from, start / due / completion dates, status and TAT.
 * HQ, the regional manager and store creators choose the responsible person here.
 */
export function StepTracker({ store }: { store: StoreDetail }) {
  const rows = store.modules.filter((m) => m.tracking);
  const unassigned = rows.filter((m) => !m.done && !m.assignee).length;
  const done = rows.filter((m) => m.tracking?.tat.kind === "completed");
  // Steps done before the store was added part-way count as completed, without a TAT.
  const before = rows.filter((m) => m.tracking?.tat.kind === "before_tracker").length;
  const avg = done.length ? Math.round((done.reduce((t, m) => t + (m.tracking?.tatDays ?? 0), 0) / done.length) * 10) / 10 : null;
  const late = done.filter((m) => (m.tracking?.daysLate ?? 0) > 0).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {done.length + before} of {rows.length} steps completed
          {before > 0 && ` (${before} before the store joined the tracker)`}
          {avg !== null && ` · average TAT ${avg} day${avg === 1 ? "" : "s"}`}
          {done.length > 0 && ` · ${late} completed after the due date`}
          {unassigned > 0 && (
            <span className="ml-1 inline-flex items-center gap-1 font-medium text-amber-800">
              · <UserX className="size-3.5" aria-hidden /> {unassigned} open step{unassigned === 1 ? "" : "s"} without a responsible person
            </span>
          )}
        </p>
        <ExportButtons href={`/api/reports/activities?storeId=${store.id}`} excelLabel="Store report (Excel)" />
      </div>
      <Card className="py-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="min-w-44 px-2.5 py-2.5 font-medium">Step</th>
                <th className="w-44 px-2.5 py-2.5 font-medium">Responsible person</th>
                <th className="min-w-28 px-2.5 py-2.5 font-medium">Status</th>
                <th className="min-w-40 px-2.5 py-2.5 font-medium">Pending from</th>
                <th className="px-2.5 py-2.5 font-medium whitespace-nowrap">Start · due · completed</th>
                <th className="px-2.5 py-2.5 font-medium">TAT</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const t = m.tracking!;
                return (
                  <tr key={m.id} className={cn("border-b align-top last:border-0", t.overdue && "bg-red-50/40")}>
                    <td className="px-2.5 py-2.5">
                      <Link href={`/stores/${store.id}/modules/${m.moduleType}`} className="font-medium hover:underline">
                        <span className="mr-1 font-mono text-xs text-muted-foreground">{m.code}</span>
                        {m.displayName}
                      </Link>
                      <p className="text-xs text-muted-foreground">{t.teams}</p>
                    </td>
                    <td className="px-2.5 py-2">
                      {store.canAssign && !m.done ? (
                        <AssigneeSelect moduleId={m.id} stepName={m.displayName} current={m.assignee} options={store.assignable} stepTeams={m.editTeams} className="w-40 min-w-0" />
                      ) : (
                        <span className={cn(!m.assignee && "text-muted-foreground")}>{m.assignee?.name ?? "Not assigned"}</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5">
                      <span className={cn("text-sm", t.done && "font-medium text-emerald-700", m.status === "BLOCKED" && "text-red-700")}>{t.statusLabel}</span>
                      <OverdueBadge days={m.daysOverdue} />
                      {m.status === "BLOCKED" && m.blockerReason && <p className="mt-0.5 text-xs text-red-700">{m.blockerReason}</p>}
                    </td>
                    <td className="px-2.5 py-2.5">
                      <PendingFromText p={t.pendingFrom} />
                    </td>
                    <td className="px-2.5 py-2.5">
                      <StepDates start={t.actualStart} due={t.plannedEnd} completed={t.completedOn} daysLate={t.daysLate} />
                    </td>
                    <td className="px-2.5 py-2.5">
                      <TatText tat={t.tat} label={t.tatLabel} />
                      {t.tat.kind !== "not_started" && <TatFrom fromToken={t.tatFromToken} fromJoin={t.tatFromJoin} start={t.tatStart} />}
                      {t.plannedDays !== null && t.tat.kind !== "not_started" && <p className="text-xs whitespace-nowrap text-muted-foreground">plan {t.plannedDays} days</p>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-xs text-muted-foreground">
        TAT = completion date − start date. Open steps show the days since they started. The start date is recorded when work on the step starts (or entered on the step); the completion date when it
        is marked Completed.{" "}
        {before > 0
          ? "This store was added part-way: the steps done before it joined the tracker have no TAT, and every other step counts its TAT from the day the store joined (or from its own start, if later)."
          : "Steps after the token advance count their TAT from the day the token advance was done."}
        {store.canAssign ? " The responsible person can fill in the step even if they are not in its team, and gets its alerts." : ""}
      </p>
    </div>
  );
}
