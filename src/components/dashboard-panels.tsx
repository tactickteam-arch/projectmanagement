import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, Clock, Rocket, Store, Users } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { daysBetween, parseDateOnly, todayInIndia } from "@/lib/dates";
import type { DeptDelay, DeptView } from "@/lib/department";
import type { GlanceState } from "@/lib/glance";
import type { StoreSummary } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { GlancePill } from "./store-board";

const plural = (n: number, w: string, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;

/** Colours of the five headline tiles. Each tile also says in words what it counts. */
const TILE = {
  indigo: { chip: "bg-indigo-50 text-indigo-600 ring-indigo-100", bar: "bg-indigo-500", on: "border-indigo-300 ring-indigo-200" },
  red: { chip: "bg-red-50 text-red-600 ring-red-100", bar: "bg-red-500", on: "border-red-300 ring-red-200" },
  amber: { chip: "bg-amber-50 text-amber-600 ring-amber-100", bar: "bg-amber-400", on: "border-amber-300 ring-amber-200" },
  green: { chip: "bg-emerald-50 text-emerald-600 ring-emerald-100", bar: "bg-emerald-500", on: "border-emerald-300 ring-emerald-200" },
  sky: { chip: "bg-sky-50 text-sky-600 ring-sky-100", bar: "bg-sky-500", on: "border-sky-300 ring-sky-200" },
} as const;

function Tile({
  href,
  on,
  tone,
  icon,
  label,
  value,
  caption,
  children,
  className,
}: {
  href: string;
  on: boolean;
  tone: keyof typeof TILE;
  icon: ReactNode;
  label: string;
  value: ReactNode;
  caption: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const t = TILE[tone];
  return (
    <Link
      href={href}
      aria-current={on ? "true" : undefined}
      className={cn(
        "group relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card p-4 shadow-xs transition hover:-translate-y-px hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        on && cn("ring-2", t.on),
        className,
      )}
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-sm font-medium text-muted-foreground">{label}</span>
          <span className="mt-1 block text-3xl leading-none font-semibold tracking-tight tabular-nums">{value}</span>
        </span>
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg ring-1", t.chip)} aria-hidden>
          {icon}
        </span>
      </span>
      <span className="mt-3 block text-xs text-muted-foreground">{caption}</span>
      {children}
      <span className={cn("absolute inset-x-0 bottom-0 h-1 opacity-80", t.bar)} aria-hidden />
    </Link>
  );
}

const MIX: { state: GlanceState; cls: string; label: string }[] = [
  { state: "RED", cls: "bg-red-500", label: "Red" },
  { state: "AMBER", cls: "bg-amber-400", label: "Amber" },
  { state: "GREEN", cls: "bg-emerald-500", label: "Green" },
  { state: "DONE", cls: "bg-sky-500", label: "Launched" },
  { state: "ON_HOLD", cls: "bg-orange-300", label: "On hold" },
  { state: "DROPPED", cls: "bg-zinc-300", label: "Dropped" },
];

/** Headline tiles: stores in the pipeline, then Red / Amber / Green / Launched. A tile filters the board; tap it again to show every store. */
export function KpiTiles({ stores, active, hrefFor }: { stores: StoreSummary[]; active: string | null; hrefFor: (key: string | null) => string }) {
  const count = (st: GlanceState) => stores.filter((s) => s.glance.state === st).length;
  const pipeline = stores.filter((s) => !["DONE", "DROPPED"].includes(s.glance.state)).length;
  const hold = count("ON_HOLD");
  const tile = (key: string) => ({ href: hrefFor(active === key ? null : key), on: active === key });
  const total = stores.length || 1;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" aria-label="Stores by status">
      <li className="col-span-2 sm:col-span-3 xl:col-span-1">
        <Tile
          href={hrefFor(null)}
          on={false}
          tone="indigo"
          icon={<Store className="size-5" />}
          label="Active stores"
          value={pipeline}
          caption={`${plural(stores.length, "store")} in all${hold ? ` · ${hold} on hold` : ""}`}
          className="h-full"
        >
          {stores.length > 0 && (
            <span className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={MIX.map((m) => `${count(m.state)} ${m.label}`).join(", ")}>
              {MIX.map((m) => {
                const n = count(m.state);
                return n ? <span key={m.state} className={cn("h-full", m.cls)} style={{ width: `${(n / total) * 100}%` }} title={`${n} ${m.label}`} /> : null;
              })}
            </span>
          )}
        </Tile>
      </li>
      <li>
        <Tile {...tile("red")} tone="red" icon={<AlertTriangle className="size-5" />} label="Red" value={count("RED")} caption="A step is late or blocked" className="h-full" />
      </li>
      <li>
        <Tile {...tile("amber")} tone="amber" icon={<Clock className="size-5" />} label="Amber" value={count("AMBER")} caption="Due soon, or waiting for an approval" className="h-full" />
      </li>
      <li>
        <Tile {...tile("green")} tone="green" icon={<CheckCircle2 className="size-5" />} label="Green" value={count("GREEN")} caption="On track" className="h-full" />
      </li>
      <li>
        <Tile {...tile("done")} tone="sky" icon={<Rocket className="size-5" />} label="Launched" value={count("DONE")} caption="Soft launched" className="h-full" />
      </li>
    </ul>
  );
}

function Panel({ title, icon, tone, footer, children }: { title: string; icon: ReactNode; tone: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col rounded-xl border bg-card shadow-xs">
      <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
        <span className={cn("grid size-7 place-items-center rounded-md", tone)} aria-hidden>
          {icon}
        </span>
        {title}
      </h2>
      <div className="flex-1 px-2 py-2">{children}</div>
      {footer && <div className="border-t px-4 py-2.5 text-sm">{footer}</div>}
    </section>
  );
}

function FooterLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
      {children} <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="px-2 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

/** The most urgent stores: the step behind the colour, why, and who it is waiting on. */
export function AttentionPanel({ stores }: { stores: StoreSummary[] }) {
  const urgent = stores
    .filter((s) => s.glance.state === "RED" || s.glance.state === "AMBER")
    .sort((a, b) => a.glance.urgency - b.glance.urgency)
    .slice(0, 5);
  return (
    <Panel title="Needs attention" icon={<AlertTriangle className="size-4" />} tone="bg-red-50 text-red-600" footer={<FooterLink href="/hq/reports/delays">All delays</FooterLink>}>
      {urgent.length ? (
        <ul className="space-y-0.5">
          {urgent.map((s) => {
            const g = s.glance;
            return (
              <li key={s.id}>
                <Link href={g.current ? `/stores/${s.id}/modules/${g.current.moduleType}` : `/stores/${s.id}`} className="block rounded-lg px-2 py-2 hover:bg-muted/60">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{s.name}</span>
                    <GlancePill state={g.state} className="shrink-0" />
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {g.current ? `${g.current.code} ${g.current.name}` : "—"} · <span className={cn(g.state === "RED" ? "text-red-700" : "text-amber-800")}>{g.stateText}</span>
                    {g.waitingOn ? ` · ${g.waitingOn}` : ""}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Quiet>Nothing is late or waiting. Every store is on track.</Quiet>
      )}
    </Panel>
  );
}

/** Which departments hold the late steps now. A row opens the board for that department. */
export function DeptDelaysPanel({ delays, hrefFor }: { delays: DeptDelay[]; hrefFor: (dept: string) => string }) {
  const top = delays.slice(0, 6);
  const max = Math.max(1, ...top.map((d) => d.late));
  return (
    <Panel
      title="Late steps by department"
      icon={<Users className="size-4" />}
      tone="bg-violet-50 text-violet-600"
      footer={<span className="text-xs text-muted-foreground">Counts late steps waiting on each department now. Tap one to see its stores.</span>}
    >
      {top.length ? (
        <ul className="space-y-0.5">
          {top.map((d) => (
            <li key={d.dept}>
              <Link href={hrefFor(d.dept)} className="block rounded-lg px-2 py-2 hover:bg-muted/60">
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-medium">{d.label}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    <span className="font-semibold text-red-700">{d.late}</span> late · {plural(d.stores, "store")}
                  </span>
                </span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-gradient-to-r from-red-400 to-red-600" style={{ width: `${(d.late / max) * 100}%` }} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Quiet>No department has a late step.</Quiet>
      )}
    </Panel>
  );
}

/** The next target launches, soonest first. */
export function LaunchingNextPanel({ stores }: { stores: StoreSummary[] }) {
  const today = todayInIndia();
  const next = stores
    .filter((s) => !s.glance.launched && s.targetLaunchDate && !["ON_HOLD", "DROPPED"].includes(s.glance.state))
    .sort((a, b) => (a.targetLaunchDate as string).localeCompare(b.targetLaunchDate as string))
    .slice(0, 5);
  return (
    <Panel title="Launching next" icon={<CalendarClock className="size-4" />} tone="bg-sky-50 text-sky-600" footer={<FooterLink href="/hq?sort=launch">All by launch date</FooterLink>}>
      {next.length ? (
        <ul className="space-y-0.5">
          {next.map((s) => {
            const d = parseDateOnly(s.targetLaunchDate as string);
            const n = daysBetween(today, d);
            return (
              <li key={s.id}>
                <Link href={`/stores/${s.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/60">
                  <span className="grid w-11 shrink-0 place-items-center rounded-lg border bg-card py-1 text-center leading-none shadow-xs">
                    <span className="text-[10px] font-semibold text-primary uppercase">{d.toLocaleString("en-IN", { month: "short", timeZone: "UTC" })}</span>
                    <span className="mt-0.5 text-base font-semibold tabular-nums">{d.getUTCDate()}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{s.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {s.city} · {n < 0 ? <span className="text-red-700">target passed {plural(-n, "day")} ago</span> : n === 0 ? "today" : `in ${plural(n, "day")}`}
                    </span>
                  </span>
                  <GlancePill state={s.glance.state} className="shrink-0" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Quiet>No launch dates yet.</Quiet>
      )}
    </Panel>
  );
}

/** Line above the board when a department is picked. */
export function DeptSummary({ label, views, reportHref }: { label: string; views: DeptView[]; reportHref: string }) {
  const late = views.reduce((t, v) => t + v.lateWithThem, 0);
  const lateStores = views.filter((v) => v.lateWithThem > 0).length;
  const now = views.reduce((t, v) => t + v.withThemNow, 0);
  const done = views.reduce((t, v) => t + v.done, 0);
  const total = views.reduce((t, v) => t + v.total, 0);
  const worst = views.reduce((m, v) => Math.max(m, v.lateWithThem ? v.maxLate : 0), 0);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-violet-50/60 px-4 py-2.5 text-sm">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-semibold text-violet-900">
          <Users className="size-4" aria-hidden /> {label}
        </span>
        <span className={cn(late ? "font-medium text-red-700" : "text-muted-foreground")}>
          {late ? `${plural(late, "step")} late with them in ${plural(lateStores, "store")} (worst ${plural(worst, "day")})` : "Nothing late with them"}
        </span>
        <span className="text-muted-foreground">· {plural(now, "step")} with them now</span>
        <span className="text-muted-foreground">
          · {done} of {total} done
        </span>
      </p>
      <FooterLink href={reportHref}>Activity report for {label}</FooterLink>
    </div>
  );
}
