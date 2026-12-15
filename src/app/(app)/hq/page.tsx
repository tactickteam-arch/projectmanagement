import { AlertTriangle, Ban, ClipboardCheck, IndianRupee, LayoutGrid, Rocket, Rows3, Store } from "lucide-react";
import Link from "next/link";
import { PipelineChart } from "@/components/charts";
import { DashboardFilters } from "@/components/dashboard-filters";
import { EmptyState, PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { BOARD_FILTERS, BoardSummary, StoreBoard } from "@/components/store-board";
import { GridLegend, StoreGrid } from "@/components/store-grid";
import { ExportButtons } from "@/components/export-buttons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OverallStatus } from "@/generated/prisma/enums";
import { requirePageUser } from "@/lib/auth/dal";
import { formatINR } from "@/lib/format";
import { dashboardSummary, listStoreSummaries, storeOwnersInScope, templateNames, type StoreFilters } from "@/lib/queries";
import { OVERALL_STATUS_LABELS, OVERALL_STATUS_ORDER } from "@/lib/status";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

const SORTS = ["code", "name", "progress", "launch", "overdue", "urgent"] as const;

/**
 * HQ home. Default: the board — one row per store with its steps as dots, the step it is on, who it
 * waits on, the launch date and one status (asked for on 14 Dec 2026). "Detailed view" keeps the
 * store × stage grid, the summary cards and the pipeline chart.
 */
export default async function HqDashboard({ searchParams }: PageProps<"/hq">) {
  const user = await requirePageUser(["SUPER_ADMIN", "REGIONAL_MANAGER", "TEAM_MEMBER"]);
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const detailed = str("view") === "detail";
  const status = str("status");
  const sort = str("sort");
  const boardKey = BOARD_FILTERS.some((f) => f.key === str("board")) ? (str("board") as string) : null;
  const filters: StoreFilters = {
    q: str("q"),
    state: str("state"),
    city: str("city"),
    status: status === "NONE" || (status && status in OverallStatus) ? (status as StoreFilters["status"]) : undefined,
    ownerId: str("ownerId"),
    launchMonth: str("launchMonth"),
    sort: SORTS.includes(sort as (typeof SORTS)[number]) ? (sort as StoreFilters["sort"]) : detailed ? undefined : "urgent",
  };

  const [filtered, allStores, owners, names] = await Promise.all([listStoreSummaries(user, filters), listStoreSummaries(user), storeOwnersInScope(user), templateNames()]);
  const boardState = BOARD_FILTERS.find((f) => f.key === boardKey)?.state;
  const stores = boardState ? filtered.filter((s) => s.glance.state === boardState) : filtered;
  const cities = [...new Set(allStores.map((s) => s.city))].sort();
  // The export lists the same stores in the same order as the screen.
  const exportQs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]);
  const scope = user.role === "SUPER_ADMIN" || !user.regionStates.length ? "All new outlets across India" : `Stores in your region (${user.regionStates.join(", ")})`;

  /** Same page with one query value changed (null removes it). */
  const hrefWith = (key: string, value: string | null) => {
    const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string" && v) as [string, string][]);
    if (value) q.set(key, value);
    else q.delete(key);
    return q.size ? `/hq?${q.toString()}` : "/hq";
  };

  const header = (
    <PageHeader
      title="Store launch dashboard"
      description={detailed ? `${scope}, step by step through the launch flow.` : `${scope}: where each store is, and who it is waiting on.`}
      actions={<ExportButtons href={`/api/stores${exportQs.size ? `?${exportQs.toString()}` : ""}`} />}
    />
  );
  const toggle = (
    <nav aria-label="Dashboard view" className="inline-flex rounded-lg border bg-card p-0.5 text-sm shadow-xs">
      {[
        { on: !detailed, href: hrefWith("view", null), label: "Board", Icon: Rows3 },
        { on: detailed, href: hrefWith("view", "detail"), label: "Detailed view", Icon: LayoutGrid },
      ].map((v) => (
        <Link key={v.label} href={v.href} aria-current={v.on ? "page" : undefined} className={cn("inline-flex min-h-8 items-center gap-1.5 rounded-md px-3 py-1 font-medium", v.on ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
          <v.Icon className="size-4" aria-hidden />
          {v.label}
        </Link>
      ))}
    </nav>
  );

  if (!detailed) {
    const awaiting = allStores.reduce((t, s) => t + s.pendingApprovalCount, 0);
    return (
      <>
        {header}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <BoardSummary stores={allStores} active={boardKey} hrefFor={(k) => hrefWith("board", k)} />
          {toggle}
        </div>
        <section aria-labelledby="board-title" className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="board-title" className="font-semibold">
              Where each store is <span className="text-sm font-normal text-muted-foreground">({stores.length} of {allStores.length})</span>
            </h2>
            {awaiting > 0 && (
              <Link href="/hq/approvals" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                <ClipboardCheck className="size-4" aria-hidden /> {awaiting} step{awaiting === 1 ? "" : "s"} waiting for approval
              </Link>
            )}
          </div>
          <DashboardFilters owners={owners} cities={cities} defaultSort="urgent" />
          {stores.length ? (
            <StoreBoard stores={stores} />
          ) : (
            <EmptyState title="No stores match these filters">Try clearing a filter or searching for a different store.</EmptyState>
          )}
          <p className="text-xs text-muted-foreground">
            Dots: ● done · ○ to do · the ringed dot is the step it is on now. Red = a step is late or blocked · Amber = due within 3 days, late to start, or waiting for an approval or payment · Green = on track. Tap a store to open it.
          </p>
        </section>
      </>
    );
  }

  const summary = await dashboardSummary(user, allStores);
  const chartData = [
    { label: "Location filing", count: summary.byStatus.find((b) => b.status === "NONE")?.count ?? 0 },
    ...OVERALL_STATUS_ORDER.map((s) => ({ label: OVERALL_STATUS_LABELS[s], count: summary.byStatus.find((b) => b.status === s)?.count ?? 0 })),
  ].filter((d) => d.count > 0);

  return (
    <>
      {header}
      <div className="mb-4 flex justify-end">{toggle}</div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Stores in pipeline" value={summary.pipeline} hint="Not yet launched or dropped" icon={<Store className="size-4" />} />
        <StatCard label="Launched this month" value={summary.launchedThisMonth} icon={<Rocket className="size-4" />} tone="success" />
        <StatCard
          label="Delayed stores"
          value={summary.delayedStores}
          hint="With an overdue step"
          icon={<AlertTriangle className="size-4" />}
          tone={summary.delayedStores ? "danger" : "default"}
          href="/hq/reports/delays"
        />
        <StatCard
          label="Blocked stores"
          value={summary.blockedStores}
          hint="With a blocked step"
          icon={<Ban className="size-4" />}
          tone={summary.blockedStores ? "warning" : "default"}
          href="/hq?view=detail&sort=overdue"
        />
        <StatCard
          label="Total spend (actual)"
          value={formatINR(summary.actualSpend, true)}
          hint={`Estimated ${formatINR(summary.estSpend, true)}`}
          icon={<IndianRupee className="size-4" />}
          href="/hq/reports/costs"
        />
        <StatCard label="Awaiting approval" value={summary.pendingApprovals} hint="Steps sent to Boss + CEO, RK or Accounts" icon={<ClipboardCheck className="size-4" />} href="/hq/approvals" />
      </div>

      <div className="mt-6 space-y-6">
        <section aria-labelledby="grid-title" className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 id="grid-title" className="font-semibold">
              Store × step status <span className="text-sm font-normal text-muted-foreground">({stores.length} of {allStores.length})</span>
            </h2>
            <GridLegend />
          </div>
          <DashboardFilters owners={owners} cities={cities} />
          {stores.length ? (
            <StoreGrid stores={stores} names={names} />
          ) : (
            <EmptyState title="No stores match these filters">Try clearing a filter or searching for a different store.</EmptyState>
          )}
        </section>
        <aside className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Pipeline by stage</CardTitle>
            </CardHeader>
            <CardContent>{chartData.length ? <PipelineChart data={chartData} /> : <p className="text-sm text-muted-foreground">No stores yet.</p>}</CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Needs attention</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {allStores
                .filter((s) => s.overdueCount || s.blockedCount)
                .slice(0, 6)
                .map((s) => (
                  <Link key={s.id} href={`/stores/${s.id}`} className="block rounded-md border p-2.5 hover:bg-muted/40">
                    <p className="font-medium">{s.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[s.overdueCount && `${s.overdueCount} overdue`, s.blockedCount && `${s.blockedCount} blocked`].filter(Boolean).join(" · ")}
                    </p>
                  </Link>
                ))}
              {!allStores.some((s) => s.overdueCount || s.blockedCount) && <p className="text-muted-foreground">Nothing overdue or blocked.</p>}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
