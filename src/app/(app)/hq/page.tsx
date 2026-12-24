import { AlertTriangle, Ban, ClipboardCheck, IndianRupee, LayoutGrid, Plus, Rocket, Rows3, Store } from "lucide-react";
import Link from "next/link";
import { PipelineChart } from "@/components/charts";
import { AttentionPanel, DeptDelaysPanel, DeptSummary, KpiTiles, LaunchingNextPanel } from "@/components/dashboard-panels";
import { DashboardFilters, SortSelect } from "@/components/dashboard-filters";
import { EmptyState, PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { BoardLegend, StoreBoard } from "@/components/store-board";
import { GridLegend, StoreGrid } from "@/components/store-grid";
import { ExportButtons } from "@/components/export-buttons";
import { Button } from "@/components/ui/button";
import { OverallStatus } from "@/generated/prisma/enums";
import { requirePageUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { boardView, delaysByDepartment, isBoardKey, isDepartment } from "@/lib/department";
import { formatINR } from "@/lib/format";
import { dashboardSummary, listStoreSummaries, storeOwnersInScope, templateNames, type StoreFilters } from "@/lib/queries";
import { OVERALL_STATUS_LABELS, OVERALL_STATUS_ORDER } from "@/lib/status";
import { TEAMS } from "@/lib/teams";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

const SORTS = ["code", "name", "progress", "launch", "overdue", "urgent"] as const;

/**
 * HQ home. Default: headline tiles (Red / Amber / Green / Launched), what needs attention, late steps
 * by department, the next launches, then the board — one row per store with its steps as dots, the
 * step it is on, who it waits on, the launch date and one status (asked for on 14 Dec 2026). A
 * department filter (23 Dec 2026) shows each store through that department's steps. "Detailed view"
 * keeps the store × stage grid, the summary cards and the pipeline chart.
 */
export default async function HqDashboard({ searchParams }: PageProps<"/hq">) {
  const user = await requirePageUser(["SUPER_ADMIN", "REGIONAL_MANAGER", "TEAM_MEMBER"]);
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string) : undefined);
  const detailed = str("view") === "detail";
  const status = str("status");
  const sort = str("sort");
  const boardKey = isBoardKey(str("board")) ? (str("board") as string) : null;
  const dept = !detailed && isDepartment(str("dept")) ? (str("dept") as keyof typeof TEAMS) : null;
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
  const { stores, views } = boardView(filtered, { board: boardKey, dept, sortByDept: !sort || sort === "urgent" });
  const cities = [...new Set(allStores.map((s) => s.city))].sort();
  // The export lists the same stores in the same order as the screen.
  const exportQs = new URLSearchParams(Object.entries({ ...filters, board: boardKey, dept }).filter(([, v]) => v) as [string, string][]);
  const scope = user.role === "SUPER_ADMIN" || !user.regionStates.length ? "All new outlets across India" : `Stores in your region (${user.regionStates.join(", ")})`;
  const today = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" });

  /** Same page with one query value changed (null removes it). */
  const hrefWith = (key: string, value: string | null, drop: string[] = []) => {
    const q = new URLSearchParams(Object.entries(sp).filter(([k, v]) => typeof v === "string" && v && !drop.includes(k)) as [string, string][]);
    if (value) q.set(key, value);
    else q.delete(key);
    return q.size ? `/hq?${q.toString()}` : "/hq";
  };

  const header = (
    <PageHeader
      title="Store launch dashboard"
      description={
        <>
          <span className="font-medium text-foreground/80">{today}</span> · {detailed ? `${scope}, step by step through the launch flow.` : `${scope}: where each store is, and who it is waiting on.`}
        </>
      }
      actions={
        <>
          <ExportButtons href={`/api/stores${exportQs.size ? `?${exportQs.toString()}` : ""}`} />
          {can.createStore(user) && (
            <Button asChild size="sm">
              <Link href="/stores/new">
                <Plus className="size-4" /> Add store
              </Link>
            </Button>
          )}
        </>
      }
    />
  );
  const toggle = (
    <nav aria-label="Dashboard view" className="inline-flex rounded-lg border bg-muted/60 p-0.5 text-sm">
      {[
        { on: !detailed, href: hrefWith("view", null), label: "Board", Icon: Rows3 },
        { on: detailed, href: hrefWith("view", "detail", ["dept"]), label: "Detailed view", Icon: LayoutGrid },
      ].map((v) => (
        <Link
          key={v.label}
          href={v.href}
          aria-current={v.on ? "page" : undefined}
          className={cn("inline-flex min-h-7 items-center gap-1.5 rounded-md px-3 py-1 font-medium transition-colors", v.on ? "bg-card text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground")}
        >
          <v.Icon className="size-4" aria-hidden />
          {v.label}
        </Link>
      ))}
    </nav>
  );

  if (!detailed) {
    const awaiting = allStores.reduce((t, s) => t + s.pendingApprovalCount, 0);
    const delays = delaysByDepartment(allStores);
    return (
      <>
        {header}
        <KpiTiles stores={allStores} active={boardKey} hrefFor={(k) => hrefWith("board", k)} />

        {allStores.length > 0 && (
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <AttentionPanel stores={allStores} />
            <DeptDelaysPanel delays={delays} hrefFor={(d) => hrefWith("dept", d)} />
            <LaunchingNextPanel stores={allStores} />
          </div>
        )}

        <section aria-labelledby="board-title" className="mt-6 min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
            <div className="min-w-0">
              <h2 id="board-title" className="font-semibold">
                Where each store is
              </h2>
              <p className="text-xs text-muted-foreground">
                {stores.length} of {allStores.length} store{allStores.length === 1 ? "" : "s"}
                {boardKey ? ` · ${boardKey === "done" ? "launched" : boardKey} only` : ""}
                {dept ? ` · seen by ${TEAMS[dept]}` : ""}
                {awaiting > 0 && (
                  <>
                    {" · "}
                    <Link href="/hq/approvals" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                      <ClipboardCheck className="size-3.5" aria-hidden /> {awaiting} step{awaiting === 1 ? "" : "s"} waiting for approval
                    </Link>
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SortSelect defaultSort="urgent" />
              {toggle}
            </div>
          </div>
          <div className="border-b bg-muted/30 px-4 py-3">
            <DashboardFilters owners={owners} cities={cities} />
          </div>
          {dept && views && <DeptSummary label={TEAMS[dept]} views={[...views.values()]} reportHref={`/hq/reports/activities?dept=${dept}`} />}
          {stores.length ? (
            <StoreBoard stores={stores} dept={views} bare />
          ) : allStores.length ? (
            <div className="p-4">
              <EmptyState title="No stores match these filters">Try clearing a filter or searching for a different store.</EmptyState>
            </div>
          ) : (
            <div className="p-4">
              <EmptyState icon={<Store className="size-8" />} title="No stores yet">
                Stores appear here as soon as they are added.{can.createStore(user) ? " Use Add store to start the first one." : ""}
              </EmptyState>
            </div>
          )}
          <div className="border-t bg-muted/20 px-4 py-2.5">
            <BoardLegend />
          </div>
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

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="In pipeline" value={summary.pipeline} hint="Stores not yet launched or dropped" icon={<Store className="size-5" />} tone="indigo" />
        <StatCard label="Launched" value={summary.launchedThisMonth} icon={<Rocket className="size-5" />} tone="sky" hint="Soft launched this month" />
        <StatCard label="Delayed" value={summary.delayedStores} hint="Stores with an overdue step" icon={<AlertTriangle className="size-5" />} tone="red" href="/hq/reports/delays" />
        <StatCard label="Blocked" value={summary.blockedStores} hint="Stores with a blocked step" icon={<Ban className="size-5" />} tone="amber" href="/hq?view=detail&sort=overdue" />
        <StatCard
          label="Spend"
          value={formatINR(summary.actualSpend, true)}
          hint={`Actual · estimated ${formatINR(summary.estSpend, true)}`}
          icon={<IndianRupee className="size-5" />}
          tone="green"
          href="/hq/reports/costs"
        />
        <StatCard label="Approvals" value={summary.pendingApprovals} hint="Steps waiting for Boss + CEO, RK or Accounts" icon={<ClipboardCheck className="size-5" />} tone="violet" href="/hq/approvals" />
      </div>

      <section aria-labelledby="grid-title" className="mt-6 min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <div>
            <h2 id="grid-title" className="font-semibold">
              Store × step status
            </h2>
            <p className="text-xs text-muted-foreground">
              {stores.length} of {allStores.length} store{allStores.length === 1 ? "" : "s"} · &ldquo;2/5&rdquo; = steps done in that stage
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SortSelect />
            {toggle}
          </div>
        </div>
        <div className="space-y-3 border-b bg-muted/30 px-4 py-3">
          <DashboardFilters owners={owners} cities={cities} withDept={false} />
          <GridLegend />
        </div>
        {stores.length ? (
          <StoreGrid stores={stores} names={names} bare />
        ) : (
          <div className="p-4">
            <EmptyState title="No stores match these filters">Try clearing a filter or searching for a different store.</EmptyState>
          </div>
        )}
      </section>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border bg-card shadow-xs">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Pipeline by stage</h2>
          <div className="p-4">{chartData.length ? <PipelineChart data={chartData} /> : <p className="text-sm text-muted-foreground">No stores yet.</p>}</div>
        </section>
        <AttentionPanel stores={allStores} />
      </div>
    </>
  );
}
