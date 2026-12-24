import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireApiUser } from "@/lib/auth/dal";
import { exportFormat, reportResponse } from "@/lib/pdf";
import { stateName } from "@/lib/india-states";
import { delaysReport } from "@/lib/queries";
import { MODULE_STATUS_LABELS } from "@/lib/status";
import { isDepartment } from "@/lib/department";
import { TEAMS, teamsLabel } from "@/lib/teams";

/** GET /api/reports/delays — overdue modules sorted by days overdue; ?dept= one department; ?format=xlsx or ?format=pdf. */
export async function GET(request: Request) {
  return handle(async () => {
    const user = await requireApiUser(["SUPER_ADMIN", "REGIONAL_MANAGER", "TEAM_MEMBER"]);
    const sp = new URL(request.url).searchParams;
    const dept = isDepartment(sp.get("dept")) ? (sp.get("dept") as keyof typeof TEAMS) : null;
    const rows = await delaysReport(user, dept);
    const format = exportFormat(sp.get("format"));
    if (format) {
      return reportResponse(format, dept ? `delays-report-${dept.toLowerCase().replace(/_/g, "-")}` : "delays-report", `Delays report — overdue steps${dept ? ` — ${TEAMS[dept]}` : ""}`, [
        {
          name: "Overdue steps",
          columns: [
            { header: "Store code", key: "code", width: 20 },
            { header: "Store", key: "store", width: 30 },
            { header: "City", key: "city" },
            { header: "State", key: "state", pdf: false },
            { header: "Store owner", key: "owner", width: 28, pdf: false },
            { header: "Step", key: "module", width: 32 },
            { header: "Owner", key: "ownerTeams", width: 30 },
            { header: "Responsible person", key: "responsible", width: 24 },
            { header: "Pending from", key: "pendingFrom", width: 40 },
            { header: "Waiting for", key: "waiting", width: 30 },
            { header: "Status", key: "status" },
            { header: "Start date", key: "start", width: 13 },
            { header: "Planned end", key: "end", width: 14 },
            { header: "Days overdue", key: "days", width: 12 },
            { header: "TAT so far", key: "tat", width: 16 },
            { header: "Blocker reason", key: "blocker", width: 40 },
          ],
          rows: rows.map((r) => ({
            code: r.store.storeCode,
            store: r.store.name,
            city: r.store.city,
            state: stateName(r.store.state),
            owner: r.store.ownerName,
            module: `${r.code} ${r.displayName}`,
            ownerTeams: teamsLabel(r.ownerTeams),
            responsible: r.responsible?.name ?? "Not assigned",
            pendingFrom: r.pendingFrom?.text ?? "",
            waiting: r.waitingFor.join(", "),
            status: MODULE_STATUS_LABELS[r.status],
            start: r.actualStart,
            end: r.plannedEnd,
            days: r.daysOverdue,
            tat: r.tatLabel,
            blocker: r.blockerReason,
          })),
        },
      ]);
    }
    return NextResponse.json({ rows });
  });
}
