import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireApiUser } from "@/lib/auth/dal";
import { exportFormat, reportResponse } from "@/lib/pdf";
import { formatDate } from "@/lib/format";
import { stateName } from "@/lib/india-states";
import { activityReport, parseActivityFilters } from "@/lib/queries";
import { OVERALL_STATUS_LABELS } from "@/lib/status";
import { TEAMS } from "@/lib/teams";

const VIEW_TITLES = {
  pending: { title: "pending steps", file: "pending" },
  overdue: { title: "overdue steps", file: "overdue" },
  completed: { title: "completed steps", file: "completed" },
  notstarted: { title: "steps not started", file: "not-started" },
} as const;

/**
 * GET /api/reports/activities — every step with its responsible person, pending from, start / due /
 * completion dates, status and TAT, plus per-person performance; ?format=xlsx or ?format=pdf to download.
 * Filters: storeId, person (user id or "none"), state, view (all|pending|overdue|completed|notstarted), dept (team key).
 */
export async function GET(request: Request) {
  return handle(async () => {
    const user = await requireApiUser(["SUPER_ADMIN", "REGIONAL_MANAGER", "TEAM_MEMBER", "STORE_OWNER"]);
    const sp = new URL(request.url).searchParams;
    const filters = parseActivityFilters((k) => sp.get(k));
    const report = await activityReport(user, filters);
    const format = exportFormat(sp.get("format"));
    if (!format) return NextResponse.json(report);

    const one = filters.storeId ? report.stores.find((s) => s.id === filters.storeId) : null;
    // The view picked on the page is named in the title and the file name, e.g. "Activity report — pending steps".
    const view = filters.view && filters.view !== "all" ? VIEW_TITLES[filters.view] : null;
    // A department picked on the page is named too: "Activity report — Interiors — pending steps".
    const dept = filters.dept ? TEAMS[filters.dept as keyof typeof TEAMS] : null;
    const baseName = [one ? `activity-report-${one.storeCode}` : "activity-report", filters.dept?.toLowerCase().replace(/_/g, "-"), view?.file].filter(Boolean).join("-");
    const title = [one ? `Activity report — ${one.storeCode} ${one.name}` : "Activity report", dept, view?.title].filter(Boolean).join(one ? " · " : " — ");
    // A one-store report does not repeat the store on every PDF row (Excel keeps it, for filtering).
    const storeCols = one ? false : undefined;
    return reportResponse(format, baseName, title, [
      {
        name: "Activities",
        columns: [
          { header: "Store code", key: "code", width: 20, pdf: storeCols },
          { header: "Store", key: "store", width: 28, pdf: storeCols },
          { header: "City", key: "city", pdf: storeCols },
          { header: "State", key: "state", pdf: false },
          { header: "Store status", key: "storeStatus", width: 16, pdf: false },
          { header: "Step no.", key: "stepCode", width: 8 },
          { header: "Activity", key: "step", width: 32 },
          { header: "Team", key: "teams", width: 26 },
          { header: "Responsible person", key: "responsible", width: 24 },
          { header: "Status", key: "status", width: 26 },
          { header: "Pending from", key: "pendingFrom", width: 40 },
          { header: "Planned start", key: "plannedStart", width: 13, pdf: false },
          { header: "Start date", key: "start", width: 13 },
          { header: "Due date", key: "due", width: 13 },
          { header: "Completion date", key: "completed", width: 15 },
          { header: "TAT (days)", key: "tatDays", width: 10, pdf: false },
          { header: "TAT", key: "tat", width: 20 },
          { header: "TAT counted from", key: "tatFrom", width: 26 },
          { header: "Planned days", key: "plannedDays", width: 12 },
          { header: "Days late", key: "daysLate", width: 10 },
          { header: "Approved by", key: "approvedBy", width: 22 },
          { header: "Blocker reason", key: "blocker", width: 36 },
        ],
        rows: report.rows.map((r) => ({
          code: r.store.storeCode,
          store: r.store.name,
          city: r.store.city,
          state: stateName(r.store.state),
          storeStatus: r.store.overallStatus ? OVERALL_STATUS_LABELS[r.store.overallStatus] : "Location filing",
          stepCode: r.code,
          step: r.displayName,
          teams: r.teams,
          responsible: r.responsible?.name ?? "Not assigned",
          status: r.statusLabel,
          pendingFrom: r.done ? "" : (r.pendingFrom?.text ?? ""),
          plannedStart: r.plannedStart,
          start: r.actualStart,
          due: r.plannedEnd,
          completed: r.completedOn,
          tatDays: r.tatDays,
          tat: r.tatLabel,
          tatFrom: r.tat.kind === "not_started" || !r.tatStart ? "" : r.tatFromJoin ? `Joined the tracker, ${formatDate(r.tatStart)}` : r.tatFromToken ? `Token advance, ${formatDate(r.tatStart)}` : `Start date, ${formatDate(r.tatStart)}`,
          plannedDays: r.plannedDays,
          daysLate: r.daysLate !== null && r.daysLate > 0 ? r.daysLate : null,
          approvedBy: r.approvedBy,
          blocker: r.status === "BLOCKED" ? r.blockerReason : null,
        })),
      },
      {
        name: "People",
        columns: [
          { header: "Person", key: "name", width: 26 },
          { header: "Steps responsible for", key: "assigned", width: 14 },
          { header: "Completed", key: "completed", width: 12 },
          { header: "On time", key: "onTime", width: 9 },
          { header: "Completed late", key: "late", width: 14 },
          { header: "Average TAT (days)", key: "avgTat", width: 16 },
          { header: "Open", key: "open", width: 8 },
          { header: "Open & overdue", key: "overdue", width: 14 },
          { header: "Pending with them now", key: "pending", width: 18 },
          { header: "…of which overdue", key: "pendingOverdue", width: 16 },
        ],
        rows: report.performance.map((p) => ({
          name: p.name,
          assigned: p.assigned,
          completed: p.completed,
          onTime: p.onTime,
          late: p.completedLate,
          avgTat: p.avgTat,
          open: p.open,
          overdue: p.overdue,
          pending: p.pendingWithThem,
          pendingOverdue: p.pendingOverdue,
        })),
      },
    ]);
  });
}
