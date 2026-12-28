import { AlertTriangle, ClipboardList, Hourglass, ListChecks, UserX } from "lucide-react";
import Link from "next/link";
import { ActivityFilters } from "@/components/activity-filters";
import { EmptyState, PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { OverdueBadge } from "@/components/status-badge";
import { PendingFromText, StepDates, TatFrom, TatText } from "@/components/tracking-bits";
import { ExportButtons } from "@/components/export-buttons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/dal";
import { activityReport, parseActivityFilters } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const metadata = { title: "Activity report" };

/** Rows shown on the page; the Excel export has all of them. */
const MAX_ROWS = 400;

export default async function ActivityReportPage({ searchParams }: PageProps<"/hq/reports/activities">) {
  const user = await requirePageUser(["SUPER_ADMIN", "REGIONAL_MANAGER", "TEAM_MEMBER"]);
  const sp = await searchParams;
  const filters = parseActivityFilters((k) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined));
  const report = await activityReport(user, filters);
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]);
  const shown = report.rows.slice(0, MAX_ROWS);
  const multiStore = new Set(report.rows.map((r) => r.store.id)).size > 1;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Dashboard", href: "/hq" }, { label: "Activity report" }]}
        title="Activity report"
        description="Every step of every store: who is responsible, who it is pending from, start, due and completion dates, status and TAT (completion date − start date). Use it to follow up pending work, see where delays sit and how each person is doing."
        actions={
          <ExportButtons href={`/api/reports/activities${qs.size ? `?${qs.toString()}` : ""}`} />
        }
      />

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Steps tracked" value={report.counts.all} hint={filters.storeId ? "This store" : "Stores in progress and launched"} icon={<ListChecks className="size-4" />} />
          <StatCard label="Pending now" value={report.counts.pending} hint="Open steps that can be worked on or approved" icon={<Hourglass className="size-4" />} tone="warning" />
          <StatCard label="Overdue" value={report.counts.overdue} hint="Open and past the due date" icon={<AlertTriangle className="size-4" />} tone={report.counts.overdue ? "danger" : "default"} />
          <StatCard
            label="No responsible person"
            value={report.counts.unassigned}
            hint="Open steps nobody is responsible for"
            icon={<UserX className="size-4" />}
            tone={report.counts.unassigned ? "warning" : "default"}
          />
        </div>

        <ActivityFilters people={report.people} stores={report.stores} states={report.states} />

        {report.performance.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">People</CardTitle>
              <CardDescription>
                Steps each person is responsible for, how many they completed on time, their average TAT, and what is pending with them now (their own work, approvals and records).
              </CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="border-y bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">Person</th>
                      <th className="px-3 py-2 text-right font-medium">Responsible for</th>
                      <th className="px-3 py-2 text-right font-medium">Completed</th>
                      <th className="px-3 py-2 text-right font-medium">On time</th>
                      <th className="px-3 py-2 text-right font-medium">Late</th>
                      <th className="px-3 py-2 text-right font-medium">Avg TAT</th>
                      <th className="px-3 py-2 text-right font-medium">Open</th>
                      <th className="px-3 py-2 text-right font-medium">Pending with them</th>
                      <th className="px-4 py-2 text-right font-medium">…overdue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.performance.map((p) => (
                      <tr key={p.id} className="border-b last:border-0">
                        <td className="px-4 py-2">
                          <Link href={`?${new URLSearchParams({ ...(filters.storeId ? { storeId: filters.storeId } : {}), person: p.id }).toString()}`} className="inline-block py-0.5 font-medium hover:underline">
                            {p.name}
                          </Link>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.assigned}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.completed}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-emerald-800">{p.onTime}</td>
                        <td className={cn("px-3 py-2 text-right tabular-nums", p.completedLate > 0 && "text-red-700")}>{p.completedLate}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.avgTat === null ? "—" : `${p.avgTat} d`}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {p.open}
                          {p.overdue > 0 && <span className="ml-1 text-xs text-red-700">({p.overdue} overdue)</span>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.pendingWithThem}</td>
                        <td className={cn("px-4 py-2 text-right tabular-nums", p.pendingOverdue > 0 && "font-semibold text-red-700")}>{p.pendingOverdue}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {report.rows.length === 0 ? (
          <EmptyState icon={<ClipboardList className="size-8" />} title="No steps match these filters" />
        ) : (
          <Card className="overflow-hidden py-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-sm">
                <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="min-w-48 px-3 py-2.5 font-medium">{multiStore ? "Activity · store" : "Activity"}</th>
                    <th className="min-w-32 px-3 py-2.5 font-medium">Responsible</th>
                    <th className="min-w-28 px-3 py-2.5 font-medium">Status</th>
                    <th className="min-w-40 px-3 py-2.5 font-medium">Pending from</th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">Start · due · completed</th>
                    <th className="px-3 py-2.5 font-medium">TAT</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} className={cn("border-b align-top last:border-0", !r.done && r.overdue && "bg-red-50/40")}>
                      <td className="px-3 py-2.5">
                        <Link href={`/stores/${r.store.id}/modules/${r.moduleType}`} className="inline-block py-0.5 font-medium hover:underline">
                          <span className="mr-1 font-mono text-xs text-muted-foreground">{r.code}</span>
                          {r.displayName}
                        </Link>
                        {multiStore && (
                          <p className="text-xs">
                            <Link href={`/stores/${r.store.id}?tab=tracker`} className="inline-block py-1 hover:underline">
                              {r.store.name}
                            </Link>{" "}
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {r.store.storeCode} · {r.store.city}
                            </span>
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground">{r.teams}</p>
                      </td>
                      <td className={cn("px-3 py-2.5", !r.responsible && !r.done && "text-amber-800")}>{r.responsible?.name ?? "Not assigned"}</td>
                      <td className="px-3 py-2.5">
                        <span className={cn(r.done && "font-medium text-emerald-700", r.status === "BLOCKED" && "text-red-700")}>{r.statusLabel}</span>
                        {!r.done && r.overdue && r.daysLate !== null && <OverdueBadge days={r.daysLate} />}
                        {r.status === "BLOCKED" && r.blockerReason && <p className="mt-0.5 text-xs text-red-700">{r.blockerReason}</p>}
                      </td>
                      <td className="px-3 py-2.5">
                        <PendingFromText p={r.done ? null : r.pendingFrom} compact />
                      </td>
                      <td className="px-3 py-2.5">
                        <StepDates start={r.actualStart} due={r.plannedEnd} completed={r.completedOn} daysLate={r.daysLate} />
                      </td>
                      <td className="px-3 py-2.5">
                        <TatText tat={r.tat} label={r.tatLabel} />
                        {r.tat.kind !== "not_started" && <TatFrom fromToken={r.tatFromToken} fromJoin={r.tatFromJoin} start={r.tatStart} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
        {report.rows.length > MAX_ROWS && (
          <p className="text-xs text-muted-foreground">
            Showing the first {MAX_ROWS} of {report.rows.length} steps. Narrow the filters, or export to Excel for all of them.
          </p>
        )}
      </div>
    </>
  );
}
