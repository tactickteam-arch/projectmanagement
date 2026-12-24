import "server-only";
import type { ApprovalStatus, ModuleStatus, Prisma } from "@/generated/prisma/client";
import { formatDateOnly, todayInIndia } from "@/lib/dates";
import { missingPrerequisites } from "@/lib/module-rules";
import { activePeople } from "@/lib/people";
import { pendingFromAll, stepStatusLabel, type PendingFrom, type Person } from "@/lib/responsibility";
import { isDone, isOverdue } from "@/lib/status";
import { daysLate, isBeforeTracker, joinedTrackerOn, plannedDays, stepTat, tatDays, tatLabel, tokenAdvanceDoneOn, type Tat } from "@/lib/tat";
import { departmentsOf, STORE_OWNER_TEAM, teamsLabel } from "@/lib/teams";
import { getModuleDefinition, MODULE_TYPES, moduleOrder } from "@/modules";

/**
 * Activity tracking (asked for after the 1 Dec 2026 demo): for every step of every store — the
 * responsible person, the person it is pending from, start / due / completion dates, status and
 * TAT. Used by the store page, the delays report and the activity report (and their Excel exports).
 */

/** Store fields and step fields needed to track the steps. */
export const trackedStoreSelect = {
  id: true,
  storeCode: true,
  name: true,
  city: true,
  state: true,
  ownerId: true,
  overallStatus: true,
  owner: { select: { name: true } },
  modules: {
    select: {
      id: true,
      moduleType: true,
      status: true,
      approvalStatus: true,
      details: true,
      plannedStart: true,
      plannedEnd: true,
      actualStart: true,
      actualEnd: true,
      completedAt: true,
      approvedAt: true,
      blockerReason: true,
      assignee: { select: { id: true, name: true } },
      approvedBy: { select: { name: true } },
    },
  },
} satisfies Prisma.StoreSelect;

export type TrackedStore = Prisma.StoreGetPayload<{ select: typeof trackedStoreSelect }>;

export interface TemplateRef {
  moduleType: string;
  displayName: string;
  editTeams: string[];
  approverTeam: string | null;
}

export interface TrackedStep {
  id: string;
  moduleType: string;
  code: string;
  displayName: string;
  sortOrder: number;
  /** Teams that fill in the step. */
  teams: string;
  /** Departments (team keys) involved in the step: they fill it in, approve it, or record after the approval. */
  departments: string[];
  responsible: { id: string; name: string } | null;
  status: ModuleStatus;
  approvalStatus: ApprovalStatus;
  statusLabel: string;
  done: boolean;
  waitingForEarlier: boolean;
  pendingFrom: PendingFrom | null;
  plannedStart: string | null;
  /** Due date = planned end. */
  plannedEnd: string | null;
  actualStart: string | null;
  /** Date the TAT is counted from: the token advance date (steps after it), the day a part-way store joined the tracker, or the actual start. */
  tatStart: string | null;
  /** The TAT is counted from the token advance (decided 14 Dec 2026). */
  tatFromToken: boolean;
  /** The TAT is counted from the day the store joined the tracker (stores added part-way, decided 24 Dec 2026). */
  tatFromJoin: boolean;
  /** Completion date used for the TAT (actual end, or the day it was marked Completed). */
  completedOn: string | null;
  tat: Tat;
  tatLabel: string;
  tatDays: number | null;
  plannedDays: number | null;
  /** Completed: days after the due date (0 = on time). Open: days past the due date so far. */
  daysLate: number | null;
  overdue: boolean;
  blockerReason: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
}

const iso = (d: Date | null | undefined) => (d ? formatDateOnly(d) : null);

function planFrom(start: string | null, end: string | null, joined: boolean): number | null {
  const days = plannedDays(start, end);
  return joined && days !== null ? Math.max(0, days) : days;
}

/** Departments involved in a step: who fills it in, who approves it, who records after the approval (store owner left out). */
export function stepDepartments(t: { editTeams: readonly string[]; approverTeam: string | null }, moduleType: string): string[] {
  const gates = (getModuleDefinition(moduleType)?.afterApproval ?? []).flatMap((a) => a.teams);
  return [...new Set(departmentsOf([...t.editTeams, ...(t.approverTeam ? [t.approverTeam] : []), ...gates]))].filter((k) => k !== STORE_OWNER_TEAM);
}

/** Tracked steps of one store, in SOP order (retired step types are left out). */
export function trackSteps(store: TrackedStore, templates: readonly TemplateRef[], people: readonly Person[], today = todayInIndia()): TrackedStep[] {
  const todayStr = formatDateOnly(today);
  const byType = new Map(templates.map((t) => [t.moduleType, t]));
  const modules = store.modules.filter((m) => MODULE_TYPES.includes(m.moduleType) && byType.has(m.moduleType));
  const pending = pendingFromAll(
    modules.map((m) => {
      const t = byType.get(m.moduleType) as TemplateRef;
      return {
        moduleType: m.moduleType,
        displayName: t.displayName,
        code: getModuleDefinition(m.moduleType)?.code ?? "",
        status: m.status,
        approvalStatus: m.approvalStatus,
        details: m.details,
        editTeams: t.editTeams,
        approverTeam: t.approverTeam,
        assignee: m.assignee,
        actualStart: iso(m.actualStart),
        completedAt: m.completedAt?.toISOString() ?? null,
        approvedAt: m.approvedAt?.toISOString() ?? null,
      };
    }),
    people,
    store,
  );
  const tokenOn = tokenAdvanceDoneOn(modules);
  const joinedOn = joinedTrackerOn(store.modules);
  return modules
    .map((m) => {
      const t = byType.get(m.moduleType) as TemplateRef;
      const { tat, start: tatStart, fromToken, fromJoin } = stepTat(
        { moduleType: m.moduleType, status: m.status, actualStart: iso(m.actualStart), actualEnd: iso(m.actualEnd), completedAt: m.completedAt?.toISOString() ?? null, beforeTracker: isBeforeTracker(m.details) },
        tokenOn,
        todayStr,
        joinedOn,
      );
      const done = isDone(m);
      const waiting = m.status === "NOT_STARTED" && missingPrerequisites(m.moduleType, modules).length > 0;
      const plannedEnd = iso(m.plannedEnd);
      return {
        id: m.id,
        moduleType: m.moduleType,
        code: getModuleDefinition(m.moduleType)?.code ?? "",
        displayName: t.displayName,
        sortOrder: moduleOrder(m.moduleType),
        teams: teamsLabel(t.editTeams),
        departments: stepDepartments(t, m.moduleType),
        responsible: m.assignee,
        status: m.status,
        approvalStatus: m.approvalStatus,
        statusLabel: stepStatusLabel(m, waiting),
        done,
        waitingForEarlier: waiting,
        pendingFrom: pending.get(m.moduleType) ?? null,
        plannedStart: iso(m.plannedStart),
        plannedEnd,
        actualStart: iso(m.actualStart),
        tatStart,
        tatFromToken: fromToken,
        tatFromJoin: fromJoin,
        completedOn: tat.kind === "completed" || tat.kind === "before_tracker" ? tat.end : null,
        tat,
        tatLabel: tatLabel(tat),
        tatDays: tatDays(tat),
        // Days the plan allows, counted from the same day as the TAT (never below 0 for a store that joined after a due date).
        plannedDays: planFrom(fromToken || fromJoin ? tatStart : iso(m.plannedStart), plannedEnd, fromJoin),
        daysLate: tat.kind === "before_tracker" ? null : tat.kind === "completed" || isOverdue(m.plannedEnd, m.status, today) ? daysLate(tat, plannedEnd, todayStr) : plannedEnd ? 0 : null,
        overdue: isOverdue(m.plannedEnd, m.status, today),
        blockerReason: m.blockerReason,
        approvedBy: m.approvedBy?.name ?? (tat.kind === "before_tracker" ? "Done before the tracker" : null),
        approvedAt: m.approvedAt?.toISOString() ?? null,
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export interface PersonPerformance {
  id: string;
  name: string;
  /** Steps they are responsible for. */
  assigned: number;
  completed: number;
  /** Completed on or before the due date. */
  onTime: number;
  completedLate: number;
  /** Average TAT of their completed steps, in days (1 decimal). */
  avgTat: number | null;
  /** Their open steps (not completed). */
  open: number;
  /** Their open steps past the due date. */
  overdue: number;
  /** Open steps of any store that are pending from them right now (their work, approvals, records). */
  pendingWithThem: number;
  /** …of which past the due date. */
  pendingOverdue: number;
}

/** Per-person completion performance over the given rows. */
export function performanceByPerson(rows: readonly TrackedStep[]): PersonPerformance[] {
  const map = new Map<string, PersonPerformance>();
  const get = (id: string, name: string) => {
    let p = map.get(id);
    if (!p) map.set(id, (p = { id, name, assigned: 0, completed: 0, onTime: 0, completedLate: 0, avgTat: null, open: 0, overdue: 0, pendingWithThem: 0, pendingOverdue: 0 }));
    return p;
  };
  const tats = new Map<string, number[]>();
  for (const r of rows) {
    // Steps done before the store joined the tracker say nothing about the person now responsible.
    if (r.tat.kind === "before_tracker") continue;
    if (r.responsible) {
      const p = get(r.responsible.id, r.responsible.name);
      p.assigned++;
      if (r.tat.kind === "completed") {
        p.completed++;
        if (r.daysLate !== null && r.daysLate > 0) p.completedLate++;
        else p.onTime++;
        tats.set(p.id, [...(tats.get(p.id) ?? []), r.tat.days]);
      } else {
        p.open++;
        if (r.overdue) p.overdue++;
      }
    }
    if (r.pendingFrom && !r.done && r.pendingFrom.stage !== "earlier") {
      r.pendingFrom.ids.forEach((id, i) => {
        const p = get(id, r.pendingFrom!.names[i] ?? "");
        p.pendingWithThem++;
        if (r.overdue) p.pendingOverdue++;
      });
    }
  }
  for (const p of map.values()) {
    const list = tats.get(p.id);
    p.avgTat = list?.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 : null;
  }
  return [...map.values()].sort((a, b) => b.pendingOverdue - a.pendingOverdue || b.pendingWithThem - a.pendingWithThem || a.name.localeCompare(b.name));
}

/** Templates and active people, loaded once per request. */
export async function trackingContext(db: Pick<Prisma.TransactionClient, "moduleTemplate" | "user">) {
  const [templates, people] = await Promise.all([
    db.moduleTemplate.findMany({ select: { moduleType: true, displayName: true, editTeams: true, approverTeam: true } }),
    activePeople(db),
  ]);
  return { templates, people };
}
