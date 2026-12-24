import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/page-header";
import { ModuleStatusBadge } from "@/components/status-badge";
import { ExportButtons } from "@/components/export-buttons";
import { PendingFromText } from "@/components/tracking-bits";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/dal";
import { formatDate } from "@/lib/format";
import { delaysReport } from "@/lib/queries";
import { DeptFilter } from "@/components/dept-filter";
import { isDepartment } from "@/lib/department";
import { TEAMS, teamsLabel } from "@/lib/teams";

export const metadata = { title: "Delays report" };

export default async function DelaysPage({ searchParams }: PageProps<"/hq/reports/delays">) {
  const user = await requirePageUser(["SUPER_ADMIN", "REGIONAL_MANAGER", "TEAM_MEMBER"]);
  const sp = await searchParams;
  const dept = typeof sp.dept === "string" && isDepartment(sp.dept) ? sp.dept : null;
  const rows = await delaysReport(user, dept);
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Dashboard", href: "/hq" }, { label: "Delays report" }]}
        title="Delays report"
        description="Overdue SOP steps — planned end date has passed and the step is not Completed — sorted by days overdue, with the person responsible and who the step is pending from. The owning team and the responsible person get a delay alert every day."
        actions={
          <ExportButtons href={`/api/reports/delays${dept ? `?dept=${dept}` : ""}`} />
        }
      />
      <div className="mb-4">
        <DeptFilter />
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="size-8" />} title={dept ? `No overdue steps for ${TEAMS[dept as keyof typeof TEAMS]}` : "No overdue steps"} />
      ) : (
        <Card className="overflow-hidden py-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 text-right font-medium">Days overdue</th>
                  <th className="px-4 py-2.5 font-medium">Step · owner</th>
                  <th className="px-4 py-2.5 font-medium">Responsible</th>
                  <th className="px-4 py-2.5 font-medium">Pending from</th>
                  <th className="px-4 py-2.5 font-medium">Store</th>
                  <th className="px-4 py-2.5 font-medium">Store owner</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Planned end</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b align-top last:border-0">
                    <td className="px-4 py-3 text-right">
                      <span className="inline-block min-w-10 rounded bg-red-600 px-2 py-0.5 text-center text-xs font-semibold text-white tabular-nums">{r.daysOverdue}</span>
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/stores/${r.store.id}/modules/${r.moduleType}`} className="font-medium hover:underline">
                        <span className="mr-1 font-mono text-xs text-muted-foreground">{r.code}</span>
                        {r.displayName}
                      </Link>
                      <p className="text-xs text-muted-foreground">{teamsLabel(r.ownerTeams)}</p>
                      {r.waitingFor.length > 0 && <p className="mt-0.5 text-xs text-amber-700">Still waiting for {r.waitingFor.join(", ")}</p>}
                      {r.blockerReason && <p className="mt-0.5 text-xs text-red-700">Blocked: {r.blockerReason}</p>}
                    </td>
                    <td className={`px-4 py-3 ${r.responsible ? "" : "text-amber-800"}`}>
                      {r.responsible?.name ?? "Not assigned"}
                      {r.actualStart && <p className="text-xs text-muted-foreground">TAT {r.tatLabel}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <PendingFromText p={r.pendingFrom} compact />
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/stores/${r.store.id}`} className="hover:underline">
                        {r.store.name}
                      </Link>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {r.store.storeCode} · {r.store.city}
                      </p>
                    </td>
                    <td className="px-4 py-3">{r.store.ownerName}</td>
                    <td className="px-4 py-3">
                      <ModuleStatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDate(r.plannedEnd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
