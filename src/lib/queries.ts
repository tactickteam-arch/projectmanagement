import "server-only";
import type { ModuleStatus, OverallStatus, Prisma } from "@/generated/prisma/client";
import { canViewStore, storeScope, type AccessSubject } from "@/lib/auth/access";
import { can } from "@/lib/auth/permissions";
import { departmentsOf, HIDDEN_VALUE } from "@/lib/teams";
import { isDepartment, type BoardStep } from "@/lib/department";
import { daysBetween, formatDateOnly, todayInIndia } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { notFound as nextNotFound } from "next/navigation";
import { AppError, notFound } from "@/lib/errors";
import { stateName } from "@/lib/india-states";
import { missingBeforeComplete, missingPrerequisites } from "@/lib/module-rules";
import { floorsLabel, storeFloors } from "@/lib/floors";
import { assignablePeople } from "@/lib/people";
import { ragRows } from "@/lib/rag";
import { performanceByPerson, trackedStoreSelect, trackingContext, trackSteps, type TemplateRef, type TrackedStep, type TrackedStore } from "@/lib/step-tracking";
import { stepGlance, storeGlance, type StoreGlance } from "@/lib/glance";
import type { Person } from "@/lib/responsibility";
import { acRequirement, requiredLoadKw } from "@/lib/sop-rules";
import { computeProgressPercent, countDone, daysOverdue, flowModules, isDone, isOverdue, pendingGates, TOTAL_STEPS } from "@/lib/status";
import { isBeforeTracker, joinedTrackerOn, stepTat, tatLabel, tokenAdvanceDoneOn } from "@/lib/tat";
import { getModuleDefinition, MODULE_TYPES, moduleOrder, STAGE_COLUMNS } from "@/modules";
import type { AfterAction, DoneBy, FieldDef, StepGroup, StoreSource } from "@/modules/types";

const num = (d: Prisma.Decimal | null | undefined) => (d === null || d === undefined ? null : Number(d));
const iso = (d: Date | null | undefined) => (d ? formatDateOnly(d) : null);

export interface StoreFilters {
  q?: string;
  state?: string;
  city?: string;
  status?: OverallStatus | "NONE";
  ownerId?: string;
  launchMonth?: string; // YYYY-MM (target launch, or actual launch once launched)
  sort?: "code" | "name" | "progress" | "launch" | "overdue" | "urgent";
}

const storeSelect = {
  id: true,
  storeCode: true,
  name: true,
  state: true,
  city: true,
  area: true,
  pincode: true,
  lat: true,
  lng: true,
  floor: true,
  floors: true,
  floorOther: true,
  overallStatus: true,
  keyHandoverDate: true,
  expectedKeyDate: true,
  targetLaunchDate: true,
  actualLaunchDate: true,
  ownerId: true,
  owner: { select: { id: true, name: true } },
  // Everything step tracking needs (responsible person, pending from), for the at-a-glance board.
  modules: { select: { ...trackedStoreSelect.modules.select, estCost: true, actualCost: true } },
} satisfies Prisma.StoreSelect;

type StoreRow = Prisma.StoreGetPayload<{ select: typeof storeSelect }>;

export interface GridCell {
  moduleId: string;
  moduleType: string;
  status: ModuleStatus;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
  done: boolean;
  /** Approved, waiting for a gating record (e.g. HO payment). */
  awaitingRecord: boolean;
  overdue: boolean;
  daysOverdue: number;
}

/** One cell per SOP stage column of the dashboard grid. */
export interface StageCell {
  key: string;
  done: number;
  total: number;
  state: "done" | "progress" | "blocked" | "notstarted" | "pending";
  overdue: number;
  firstOpen: string | null;
}

export interface StoreSummary {
  id: string;
  storeCode: string;
  name: string;
  state: string;
  city: string;
  area: string | null;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  /** e.g. "Ground Floor, First Floor"; null if not entered. */
  floorsLabel: string | null;
  ownerId: string;
  ownerName: string;
  overallStatus: OverallStatus | null;
  progressPercent: number;
  approvedCount: number;
  totalSteps: number;
  keyHandoverDate: string | null;
  expectedKeyDate: string | null;
  daysSinceHandover: number | null;
  targetLaunchDate: string | null;
  actualLaunchDate: string | null;
  overdueCount: number;
  blockedCount: number;
  pendingApprovalCount: number;
  estCost: number;
  actualCost: number;
  cells: GridCell[];
  stages: StageCell[];
  /** Where the store is at one look: steps as dots, the current step, who it waits on, Red / Amber / Green / Done. */
  glance: StoreGlance;
  /** Every step with its departments and who it is pending with (department filter, delays by department). */
  steps: BoardStep[];
}

/** At-a-glance state of one store from its step rows (same rules as the weekly RAG and Pending From). */
function glanceOf(
  s: { overallStatus: OverallStatus | null; actualLaunchDate: Date | null; targetLaunchDate: Date | null },
  flow: TrackedStore["modules"],
  pendingFrom: (moduleType: string) => ReturnType<typeof trackSteps>[number]["pendingFrom"],
  names: Record<string, string>,
  today: Date,
): StoreGlance {
  return storeGlance(
    { overallStatus: s.overallStatus, actualLaunchDate: iso(s.actualLaunchDate), targetLaunchDate: iso(s.targetLaunchDate) },
    flow.map((m) => ({
      moduleType: m.moduleType,
      code: getModuleDefinition(m.moduleType)?.code ?? "",
      displayName: names[m.moduleType] ?? getModuleDefinition(m.moduleType)?.displayName ?? m.moduleType,
      status: m.status,
      approvalStatus: m.approvalStatus,
      details: m.details,
      plannedStart: m.plannedStart,
      plannedEnd: m.plannedEnd,
      waiting: missingPrerequisites(m.moduleType, flow).length > 0,
      pendingFrom: pendingFrom(m.moduleType),
    })),
    today,
  );
}

function summarise(s: StoreRow, today: Date, ctx: { templates: TemplateRef[]; people: Person[] }): StoreSummary {
  const flow = flowModules(s.modules);
  const cells: GridCell[] = [...flow]
    .sort((a, b) => moduleOrder(a.moduleType) - moduleOrder(b.moduleType))
    .map((m) => ({
      moduleId: m.id,
      moduleType: m.moduleType,
      status: m.status,
      approvalStatus: m.approvalStatus,
      done: isDone(m),
      awaitingRecord: m.status === "COMPLETED" && m.approvalStatus === "APPROVED" && !isDone(m),
      overdue: isOverdue(m.plannedEnd, m.status, today),
      daysOverdue: daysOverdue(m.plannedEnd, m.status, today),
    }));
  const stages: StageCell[] = STAGE_COLUMNS.map((c) => {
    const cs = cells.filter((x) => c.types.includes(x.moduleType));
    const done = cs.filter((x) => x.done).length;
    const state: StageCell["state"] =
      cs.length > 0 && done === cs.length
        ? "done"
        : cs.some((x) => x.status === "BLOCKED")
          ? "blocked"
          : cs.some((x) => (x.status === "COMPLETED" && !x.done) || x.awaitingRecord)
            ? "pending"
            : cs.some((x) => x.status !== "NOT_STARTED")
              ? "progress"
              : "notstarted";
    return { key: c.key, done, total: cs.length, state, overdue: cs.filter((x) => x.overdue).length, firstOpen: cs.find((x) => !x.done)?.moduleType ?? null };
  });
  const launched = s.actualLaunchDate !== null;
  const tracked = new Map(trackSteps(s, ctx.templates, ctx.people, today).map((t) => [t.moduleType, t]));
  const names = Object.fromEntries(ctx.templates.map((t) => [t.moduleType, t.displayName]));
  const steps: BoardStep[] = [...tracked.values()].map((t) => {
    return {
      moduleType: t.moduleType,
      code: t.code,
      name: t.displayName,
      teams: t.departments,
      done: t.done,
      status: t.status,
      overdue: t.overdue,
      daysLate: t.overdue ? (t.daysLate ?? 0) : 0,
      plannedEnd: t.plannedEnd,
      pendingStage: t.pendingFrom?.stage ?? null,
      pendingTeams: t.pendingFrom ? departmentsOf(t.pendingFrom.teamKeys).filter((k) => k !== "STORE_OWNER") : [],
      viaStep: t.pendingFrom?.viaStep ?? null,
    };
  });
  return {
    id: s.id,
    storeCode: s.storeCode,
    name: s.name,
    state: s.state,
    city: s.city,
    area: s.area,
    pincode: s.pincode,
    lat: num(s.lat),
    lng: num(s.lng),
    floorsLabel: floorsLabel(storeFloors(s), s.floorOther),
    ownerId: s.ownerId,
    ownerName: s.owner.name,
    overallStatus: s.overallStatus,
    progressPercent: computeProgressPercent(s.modules),
    approvedCount: countDone(s.modules),
    totalSteps: TOTAL_STEPS,
    keyHandoverDate: iso(s.keyHandoverDate),
    expectedKeyDate: iso(s.expectedKeyDate),
    daysSinceHandover: s.keyHandoverDate && !launched ? daysBetween(s.keyHandoverDate, today) : null,
    targetLaunchDate: iso(s.targetLaunchDate),
    actualLaunchDate: iso(s.actualLaunchDate),
    overdueCount: cells.filter((c) => c.overdue).length,
    blockedCount: cells.filter((c) => c.status === "BLOCKED").length,
    pendingApprovalCount: cells.filter((c) => c.status === "COMPLETED" && c.approvalStatus === "PENDING").length,
    estCost: flow.reduce((t, m) => t + (num(m.estCost) ?? 0), 0),
    actualCost: flow.reduce((t, m) => t + (num(m.actualCost) ?? 0), 0),
    cells,
    stages,
    glance: glanceOf(s, flow, (t) => tracked.get(t)?.pendingFrom ?? null, names, today),
    steps,
  };
}

/** Stores visible to the user (role scope always applied), with filters and sorting. */
export async function listStoreSummaries(user: AccessSubject, f: StoreFilters = {}): Promise<StoreSummary[]> {
  const today = todayInIndia();
  const and: Prisma.StoreWhereInput[] = [storeScope(user)];
  if (f.q) and.push({ OR: [{ storeCode: { contains: f.q, mode: "insensitive" } }, { name: { contains: f.q, mode: "insensitive" } }] });
  if (f.state) and.push({ state: f.state });
  if (f.city) and.push({ city: { equals: f.city, mode: "insensitive" } });
  if (f.status === "NONE") and.push({ overallStatus: null });
  else if (f.status) and.push({ overallStatus: f.status });
  if (f.ownerId) and.push({ ownerId: f.ownerId });
  if (f.launchMonth && /^\d{4}-\d{2}$/.test(f.launchMonth)) {
    const [y, m] = f.launchMonth.split("-").map(Number);
    const from = new Date(Date.UTC(y, m - 1, 1));
    const to = new Date(Date.UTC(y, m, 1));
    and.push({
      OR: [
        { actualLaunchDate: { gte: from, lt: to } },
        { actualLaunchDate: null, targetLaunchDate: { gte: from, lt: to } },
      ],
    });
  }
  const [rows, ctx] = await Promise.all([prisma.store.findMany({ where: { AND: and }, select: storeSelect, orderBy: { storeCode: "asc" } }), trackingContext(prisma)]);
  const list = rows.map((r) => summarise(r, today, ctx));
  switch (f.sort) {
    case "urgent":
      return list.sort((a, b) => a.glance.urgency - b.glance.urgency || a.storeCode.localeCompare(b.storeCode));
    case "name":
      return list.sort((a, b) => a.name.localeCompare(b.name));
    case "progress":
      return list.sort((a, b) => b.progressPercent - a.progressPercent);
    case "launch":
      return list.sort((a, b) => (a.targetLaunchDate ?? "9999").localeCompare(b.targetLaunchDate ?? "9999"));
    case "overdue":
      return list.sort((a, b) => b.overdueCount - a.overdueCount || b.blockedCount - a.blockedCount);
    default:
      return list;
  }
}

export interface DashboardSummary {
  pipeline: number;
  launchedThisMonth: number;
  delayedStores: number;
  blockedStores: number;
  estSpend: number;
  actualSpend: number;
  pendingApprovals: number;
  byStatus: { status: OverallStatus | "NONE"; count: number }[];
}

/** Summary cards: computed from all stores in the user's scope (pass them in if already loaded). */
export async function dashboardSummary(user: AccessSubject, loaded?: StoreSummary[]): Promise<DashboardSummary> {
  const all = loaded ?? (await listStoreSummaries(user));
  const today = todayInIndia();
  const month = formatDateOnly(today).slice(0, 7);
  const active = all.filter((s) => s.overallStatus !== "LAUNCHED" && s.overallStatus !== "DROPPED");
  const counts = new Map<OverallStatus | "NONE", number>();
  for (const s of all) counts.set(s.overallStatus ?? "NONE", (counts.get(s.overallStatus ?? "NONE") ?? 0) + 1);
  return {
    pipeline: active.length,
    launchedThisMonth: all.filter((s) => s.actualLaunchDate?.startsWith(month)).length,
    delayedStores: active.filter((s) => s.overdueCount > 0).length,
    blockedStores: active.filter((s) => s.blockedCount > 0).length,
    estSpend: all.reduce((t, s) => t + s.estCost, 0),
    actualSpend: all.reduce((t, s) => t + s.actualCost, 0),
    pendingApprovals: all.reduce((t, s) => t + s.pendingApprovalCount, 0),
    byStatus: [...counts.entries()].map(([status, count]) => ({ status, count })),
  };
}

const HIDDEN = HIDDEN_VALUE;

function storeValueOf(store: { name: string; storeCode: string; state: string; address: string | null; carpetAreaSqft: number | null }, src: StoreSource): string | number | null {
  if (src === "state") return stateName(store.state);
  return store[src];
}

/** Everything the store detail page needs. Returns 404 if the user cannot see the store. KYC and
 * bank values are replaced by "hidden" for users who may not see them (can.viewSensitiveField). */
export async function getStoreDetail(user: AccessSubject, storeId: string) {
  // Not a UUID (e.g. a link cut short): the store does not exist; Postgres would reject the value.
  if (!UUID_RE.test(storeId)) throw notFound("Store not found");
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    include: {
      owner: { select: { id: true, name: true, email: true, phone: true } },
      modules: {
        include: {
          attachments: { where: { snagId: null, siteUpdateId: null }, orderBy: { uploadedAt: "asc" }, select: { id: true, fileType: true, fileName: true, tag: true, sizeBytes: true, uploadedAt: true, uploadedById: true, approvedAt: true, approvedBy: { select: { name: true } } } },
          approvedBy: { select: { name: true } },
          updatedBy: { select: { name: true } },
          assignee: { select: { id: true, name: true } },
          _count: { select: { comments: true } },
        },
      },
    },
  });
  if (!store || !canViewStore(user, store)) throw notFound("Store not found");
  const templates = await prisma.moduleTemplate.findMany({ orderBy: { sortOrder: "asc" } });
  const { people } = await trackingContext(prisma);
  // Responsible person, pending-from and TAT of every step (activity tracking).
  const tracked = new Map(trackSteps(store, templates, people).map((t) => [t.moduleType, t]));
  const activity = await prisma.activityLog.findMany({
    where: { storeId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, action: true, oldValue: true, newValue: true, createdAt: true, storeModuleId: true, user: { select: { name: true } } },
  });
  const today = todayInIndia();
  const names = Object.fromEntries(templates.map((t) => [t.moduleType, t.displayName]));
  const detailsOf = (t: string) => (store.modules.find((x) => x.moduleType === t)?.details ?? {}) as Record<string, unknown>;
  const fieldsOf = (t: string) => (templates.find((x) => x.moduleType === t)?.fieldSchema ?? []) as unknown as FieldDef[];

  const modules = templates
    .map((t) => {
      const m = store.modules.find((x) => x.moduleType === t.moduleType);
      const def = getModuleDefinition(t.moduleType);
      if (!m || !def) return null;
      const fields = t.fieldSchema as unknown as FieldDef[];
      const seeField = (key: string) => can.viewSensitiveField(user, store, key);
      const raw = (m.details ?? {}) as Record<string, unknown>;
      const details: Record<string, unknown> = { ...raw };
      for (const f of fields) {
        if (f.fromStore) details[f.key] = storeValueOf(store, f.fromStore);
        else if (f.prefillFrom && (details[f.key] === undefined || details[f.key] === null)) {
          const v = detailsOf(f.prefillFrom.moduleType)[f.prefillFrom.key];
          if (v !== undefined && v !== null) details[f.key] = v;
        }
        if (f.sensitive && !seeField(f.key) && details[f.key] !== undefined && details[f.key] !== null) details[f.key] = HIDDEN;
      }
      const afterActions = (def.afterApproval ?? []).map((a: AfterAction) => ({
        ...a,
        record: (raw[a.key] ?? null) as (Record<string, unknown> & { recordedBy?: string; recordedAt?: string }) | null,
        canRecord: can.recordAfterApproval(user, store, a.teams),
      }));
      let review: { title: string; fromType: string; items: { field: FieldDef; value: unknown }[] } | null = null;
      if (def.reviewFrom) {
        const src = detailsOf(def.reviewFrom.moduleType);
        const extra = def.reviewFrom.alsoVisibleTo;
        const extraSee = (k: string) => !!extra && extra.keys.includes(k) && user.role !== "STORE_OWNER" && (user.teams ?? []).some((t) => extra.teams.includes(t));
        const fieldsSrc = fieldsOf(def.reviewFrom.moduleType);
        review = {
          title: def.reviewFrom.title,
          fromType: def.reviewFrom.moduleType,
          items: def.reviewFrom.keys
            .map((k) => fieldsSrc.find((f) => f.key === k))
            .filter((f): f is FieldDef => f !== undefined)
            .map((f) => ({ field: f, value: f.sensitive && !seeField(f.key) && !extraSee(f.key) && src[f.key] != null ? HIDDEN : (src[f.key] ?? null) })),
        };
      }
      const missing = missingPrerequisites(t.moduleType, store.modules);
      const beforeComplete = missingBeforeComplete(t.moduleType, store.modules);
      return {
        id: m.id,
        moduleType: m.moduleType,
        displayName: t.displayName,
        shortLabel: def.shortLabel,
        stage: def.stage,
        code: def.code,
        group: def.group as StepGroup,
        summary: def.summary,
        doneBy: def.doneBy as DoneBy,
        doneByLabel: def.doneByLabel,
        notes: def.notes ?? [],
        systemAction: def.systemAction ?? null,
        afterActions,
        pendingGates: pendingGates(m),
        review,
        checks: def.checks ?? [],
        requireActualEnd: def.requireActualEnd ?? false,
        editTeams: t.editTeams,
        supportTeams: def.supportTeams ?? [],
        approverTeam: t.approverTeam,
        approvalNote: def.approvalNote,
        requires: def.requires.map((r) => names[r] ?? r),
        completeAfter: (def.completeAfter ?? []).map((r) => ({ moduleType: r, name: names[r] ?? r, done: !beforeComplete.includes(r) })),
        waitingFor: missing.map((r) => names[r] ?? r),
        done: isDone(m),
        canSeeSensitive: can.viewSensitive(user, store),
        minPhotos: t.minPhotos,
        photoTag: t.photoTag,
        fields,
        status: m.status,
        approvalStatus: m.approvalStatus,
        approvalComment: m.approvalComment,
        assigneeId: m.assigneeId,
        assignee: m.assignee,
        tracking: tracked.get(t.moduleType) ?? null,
        approvedBy: m.approvedBy?.name ?? null,
        approvedAt: m.approvedAt?.toISOString() ?? null,
        completedAt: m.completedAt?.toISOString() ?? null,
        blockerReason: m.blockerReason,
        plannedStart: iso(m.plannedStart),
        plannedEnd: iso(m.plannedEnd),
        actualStart: iso(m.actualStart),
        actualEnd: iso(m.actualEnd),
        vendorName: m.vendorName,
        vendorPhone: m.vendorPhone,
        estCost: num(m.estCost),
        actualCost: num(m.actualCost),
        remarks: m.remarks,
        details,
        updatedBy: m.updatedBy?.name ?? null,
        updatedAt: m.updatedAt.toISOString(),
        overdue: isOverdue(m.plannedEnd, m.status, today),
        daysOverdue: daysOverdue(m.plannedEnd, m.status, today),
        commentCount: m._count.comments,
        // MOU files the user may not open (KYC) are listed without a link.
        attachments: m.attachments.map(({ uploadedById, ...a }) => ({ ...a, uploadedAt: a.uploadedAt.toISOString(), approvedAt: a.approvedAt?.toISOString() ?? null, hidden: !can.viewFile(user, store, { tag: a.tag, uploadedById }) })),
        canApproveDesign: can.approveDesign(user, store),
      };
    })
    .filter((m): m is NonNullable<typeof m> => m !== null);

  const area = store.carpetAreaSqft;
  const glance = glanceOf(store, flowModules(store.modules), (t) => tracked.get(t)?.pendingFrom ?? null, names, today);
  return {
    id: store.id,
    storeCode: store.storeCode,
    name: store.name,
    state: store.state,
    city: store.city,
    area: store.area,
    pincode: store.pincode,
    address: store.address,
    lat: num(store.lat),
    lng: num(store.lng),
    storeType: store.storeType,
    carpetAreaSqft: area,
    /** SOP slide 4 / 8 requirements for this store's size. */
    requirements: area ? { loadKw: requiredLoadKw(area), ac: acRequirement(area) } : null,
    floors: storeFloors(store),
    floorOther: store.floorOther,
    floorsLabel: floorsLabel(storeFloors(store), store.floorOther),
    owner: store.owner,
    ownerId: store.ownerId,
    targetLaunchDate: iso(store.targetLaunchDate),
    expectedKeyDate: iso(store.expectedKeyDate),
    keyHandoverDate: iso(store.keyHandoverDate),
    actualLaunchDate: iso(store.actualLaunchDate),
    daysSinceHandover: store.keyHandoverDate && !store.actualLaunchDate ? daysBetween(store.keyHandoverDate, today) : null,
    daysToExpectedKeys: store.expectedKeyDate && !store.keyHandoverDate ? daysBetween(today, store.expectedKeyDate) : null,
    overallStatus: store.overallStatus,
    progressPercent: computeProgressPercent(store.modules),
    approvedCount: countDone(store.modules),
    totalSteps: TOTAL_STEPS,
    createdAt: store.createdAt.toISOString(),
    /** Who may choose the responsible person of each step, and the people they can choose from. */
    canAssign: can.assignSteps(user, store),
    assignable: can.assignSteps(user, store) ? assignablePeople(people, store) : [],
    /** Everyone who can see the store: the list for a snag's responsible person. */
    people: assignablePeople(people, store),
    modules,
    /** Where the store is now, what is next and who it is waiting on. */
    glance,
    activity: activity.map((a) => ({ ...a, createdAt: a.createdAt.toISOString(), userName: a.user?.name ?? "System" })),
  };
}

/** For pages: like getStoreDetail, but renders the 404 page when the store is missing or not visible. */
export async function getStoreDetailForPage(user: AccessSubject, storeId: string) {
  try {
    return await getStoreDetail(user, storeId);
  } catch (e) {
    if (e instanceof AppError && e.status === 404) nextNotFound();
    throw e;
  }
}

export type StoreDetail = Awaited<ReturnType<typeof getStoreDetail>>;
export type ModuleView = StoreDetail["modules"][number];

/** Approvals queue: Completed steps waiting for approval, oldest first. SuperAdmin sees every step;
 * other users see the steps their teams approve (Boss + CEO, RK, Accounts). */
/** For the menu: can this user approve any step, and how many approvals are waiting for them? */
export async function approvalsBadge(user: AccessSubject): Promise<{ canApprove: boolean; count: number }> {
  if (user.role === "STORE_OWNER") return { canApprove: false, count: 0 };
  const templates = await prisma.moduleTemplate.findMany({ select: { moduleType: true, approverTeam: true } });
  const approvable = templates
    .filter((t) => MODULE_TYPES.includes(t.moduleType) && (user.role === "SUPER_ADMIN" || (t.approverTeam !== null && (user.teams ?? []).includes(t.approverTeam))))
    .map((t) => t.moduleType);
  if (approvable.length === 0) return { canApprove: false, count: 0 };
  const count = await prisma.storeModule.count({ where: { status: "COMPLETED", approvalStatus: "PENDING", moduleType: { in: approvable }, store: storeScope(user) } });
  return { canApprove: true, count };
}

export async function approvalsQueue(user: AccessSubject) {
  const templates = await prisma.moduleTemplate.findMany({ select: { moduleType: true, displayName: true, approverTeam: true } });
  const approvable = templates
    .filter((t) => MODULE_TYPES.includes(t.moduleType) && (user.role === "SUPER_ADMIN" || (t.approverTeam !== null && (user.teams ?? []).includes(t.approverTeam))))
    .map((t) => t.moduleType);
  if (approvable.length === 0) return [];
  const rows = await prisma.storeModule.findMany({
    where: { status: "COMPLETED", approvalStatus: "PENDING", moduleType: { in: approvable }, store: storeScope(user) },
    orderBy: [{ completedAt: "asc" }, { updatedAt: "asc" }],
    select: {
      id: true,
      moduleType: true,
      completedAt: true,
      updatedAt: true,
      actualCost: true,
      _count: { select: { attachments: { where: { snagId: null, siteUpdateId: null } } } },
      updatedBy: { select: { name: true } },
      store: { select: { id: true, storeCode: true, name: true, city: true, state: true } },
    },
  });
  return rows.map((r) => {
    const t = templates.find((x) => x.moduleType === r.moduleType);
    return {
      id: r.id,
      moduleType: r.moduleType,
      displayName: t?.displayName ?? r.moduleType,
      code: getModuleDefinition(r.moduleType)?.code ?? "",
      approverTeam: t?.approverTeam ?? null,
      submittedAt: (r.completedAt ?? r.updatedAt).toISOString(),
      submittedBy: r.updatedBy?.name ?? null,
      attachments: r._count.attachments,
      actualCost: num(r.actualCost),
      store: r.store,
    };
  });
}

/** "My tasks": open steps that the user's teams fill in, plus records their teams must make after
 * an approval (HO pays the token advance, "Records the APX PO number" records the APX PO), across the stores they see.
 * A step is "ready" once its earlier steps are done. */
export async function myTasks(user: AccessSubject) {
  const templates = await prisma.moduleTemplate.findMany({ orderBy: { sortOrder: "asc" } });
  const teams = user.teams ?? [];
  const mine = templates.filter((t) => MODULE_TYPES.includes(t.moduleType) && t.editTeams.some((x) => teams.includes(x))).map((t) => t.moduleType);
  const recordTypes = templates
    .filter((t) => getModuleDefinition(t.moduleType)?.afterApproval?.some((a) => a.teams.some((x) => teams.includes(x))))
    .map((t) => t.moduleType);
  const assignedCount = await prisma.storeModule.count({ where: { assigneeId: user.id } });
  if (mine.length === 0 && recordTypes.length === 0 && assignedCount === 0) return { teamsWithSteps: [] as string[], items: [], records: [] };
  const today = todayInIndia();
  const stores = await prisma.store.findMany({
    where: { AND: [storeScope(user), { OR: [{ overallStatus: null }, { overallStatus: { notIn: ["LAUNCHED", "DROPPED"] } }] }] },
    select: {
      id: true,
      storeCode: true,
      name: true,
      city: true,
      state: true,
      overallStatus: true,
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
          approvalComment: true,
          blockerReason: true,
          assignee: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { storeCode: "asc" },
  });
  const names = Object.fromEntries(templates.map((t) => [t.moduleType, t.displayName]));
  const todayStr = formatDateOnly(today);
  const storeOf = (s: (typeof stores)[number]) => ({ id: s.id, storeCode: s.storeCode, name: s.name, city: s.city, state: s.state, overallStatus: s.overallStatus });
  const items = stores.flatMap((s) => {
    const tokenOn = tokenAdvanceDoneOn(s.modules);
    const joinedOn = joinedTrackerOn(s.modules);
    return s.modules
      // My teams' steps, and steps I am responsible for (even outside my teams).
      .filter((m) => MODULE_TYPES.includes(m.moduleType) && (mine.includes(m.moduleType) || m.assignee?.id === user.id) && !(m.status === "COMPLETED" && m.approvalStatus === "APPROVED"))
      .map((m) => {
        const waitingFor = missingPrerequisites(m.moduleType, s.modules).map((r) => names[r] ?? r);
        const t = templates.find((x) => x.moduleType === m.moduleType);
        const code = getModuleDefinition(m.moduleType)?.code ?? "";
        // Red / Amber / Green of this step in words (same rule as the weekly RAG).
        const glance = stepGlance(
          { moduleType: m.moduleType, code, displayName: names[m.moduleType] ?? m.moduleType, status: m.status, approvalStatus: m.approvalStatus, details: m.details, plannedStart: m.plannedStart, plannedEnd: m.plannedEnd, waiting: waitingFor.length > 0, pendingFrom: null },
          today,
        );
        return {
          id: m.id,
          moduleType: m.moduleType,
          displayName: names[m.moduleType] ?? m.moduleType,
          code,
          sortOrder: moduleOrder(m.moduleType),
          rag: glance.rag,
          ragText: glance.reason === "late-waiting" && waitingFor.length ? `held up by ${waitingFor[0]}` : glance.text,
          status: m.status,
          approvalStatus: m.approvalStatus,
          approverTeam: t?.approverTeam ?? null,
          approvalComment: m.approvalComment,
          blockerReason: m.blockerReason,
          plannedStart: iso(m.plannedStart),
          plannedEnd: iso(m.plannedEnd),
          overdue: isOverdue(m.plannedEnd, m.status, today),
          daysOverdue: daysOverdue(m.plannedEnd, m.status, today),
          waitingFor,
          responsible: m.assignee,
          assignedToMe: m.assignee?.id === user.id,
          tatLabel: tatLabel(stepTat({ moduleType: m.moduleType, status: m.status, actualStart: iso(m.actualStart), actualEnd: iso(m.actualEnd), completedAt: m.completedAt?.toISOString() ?? null, beforeTracker: isBeforeTracker(m.details) }, tokenOn, todayStr, joinedOn).tat),
          store: storeOf(s),
        };
      });
  });
  items.sort((a, b) => b.daysOverdue - a.daysOverdue || (a.plannedEnd ?? "9999").localeCompare(b.plannedEnd ?? "9999") || a.sortOrder - b.sortOrder);
  const records = stores.flatMap((s) =>
    s.modules
      .filter((m) => recordTypes.includes(m.moduleType) && m.status === "COMPLETED" && m.approvalStatus === "APPROVED")
      .flatMap((m) => {
        const details = (m.details ?? {}) as Record<string, unknown>;
        return (getModuleDefinition(m.moduleType)?.afterApproval ?? [])
          .filter((a) => a.teams.some((x) => teams.includes(x)) && !details[a.key])
          .map((a) => ({ id: `${m.id}:${a.key}`, moduleId: m.id, moduleType: m.moduleType, displayName: names[m.moduleType] ?? m.moduleType, label: a.label, pendingText: a.pendingText, gate: a.gate ?? false, store: storeOf(s) }));
      }),
  );
  return {
    teamsWithSteps: [...new Set(templates.filter((t) => mine.includes(t.moduleType)).flatMap((t) => t.editTeams).filter((x) => teams.includes(x)))],
    items,
    records,
  };
}

export interface MyAlerts {
  /** Late steps with the user: theirs, or their team's with nobody responsible yet. Steps still
   * waiting for an earlier step are left out (the delay is not theirs). Worst first, at most 5. */
  late: { storeId: string; storeName: string; moduleType: string; code: string; name: string; daysLate: number }[];
  lateCount: number;
  /** Unread alerts, newest first, at most 5. */
  unread: { id: string; message: string; createdAt: string; href: string }[];
  unreadCount: number;
}

/** Alert link: the step, else the store, else the delays report or the alerts page. */
export function notificationHref(n: { type: string; storeId: string | null; storeModule: { moduleType: string } | null }): string | null {
  if (n.storeId) return n.storeModule ? `/stores/${n.storeId}/modules/${n.storeModule.moduleType}` : `/stores/${n.storeId}`;
  return n.type === "overdue_summary" ? "/hq/reports/delays" : null;
}

/** What needs the user now: the red bar at the top of every page and the pop-up after sign-in. */
export async function myAlerts(user: AccessSubject & { id: string }): Promise<MyAlerts> {
  const today = todayInIndia();
  const teams = user.teams ?? [];
  const templates = await prisma.moduleTemplate.findMany({ select: { moduleType: true, displayName: true, editTeams: true } });
  const teamTypes = templates.filter((t) => MODULE_TYPES.includes(t.moduleType) && t.editTeams.some((x) => teams.includes(x))).map((t) => t.moduleType);
  const [rows, unread, unreadCount] = await Promise.all([
    prisma.storeModule.findMany({
      where: {
        moduleType: { in: [...MODULE_TYPES] },
        plannedEnd: { lt: today },
        status: { not: "COMPLETED" },
        store: { AND: [storeScope(user), { OR: [{ overallStatus: null }, { overallStatus: { notIn: ["LAUNCHED", "DROPPED", "ON_HOLD"] } }] }] },
        OR: [{ assigneeId: user.id }, { assigneeId: null, moduleType: { in: teamTypes } }],
      },
      orderBy: { plannedEnd: "asc" },
      take: 60,
      select: { moduleType: true, status: true, plannedEnd: true, store: { select: { id: true, name: true, modules: { select: { moduleType: true, status: true, approvalStatus: true, details: true } } } } },
    }),
    prisma.notification.findMany({
      where: { userId: user.id, isRead: false },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, type: true, message: true, createdAt: true, storeId: true, storeModule: { select: { moduleType: true } } },
    }),
    prisma.notification.count({ where: { userId: user.id, isRead: false } }),
  ]);
  const names = Object.fromEntries(templates.map((t) => [t.moduleType, t.displayName]));
  const late = rows
    .filter((r) => missingPrerequisites(r.moduleType, r.store.modules).length === 0)
    .map((r) => ({
      storeId: r.store.id,
      storeName: r.store.name,
      moduleType: r.moduleType,
      code: getModuleDefinition(r.moduleType)?.code ?? "",
      name: names[r.moduleType] ?? r.moduleType,
      daysLate: daysOverdue(r.plannedEnd, r.status, today),
    }))
    .sort((a, b) => b.daysLate - a.daysLate);
  return {
    late: late.slice(0, 5),
    lateCount: late.length,
    unread: unread.map((n) => ({ id: n.id, message: n.message, createdAt: n.createdAt.toISOString(), href: notificationHref(n) ?? "/notifications" })),
    unreadCount,
  };
}

/** For the menu: open steps the user is responsible for (so "My tasks" shows even without a team). */
export async function assignedOpenCount(user: AccessSubject): Promise<number> {
  if (user.role === "STORE_OWNER") return 0;
  return prisma.storeModule.count({
    where: { assigneeId: user.id, moduleType: { in: [...MODULE_TYPES] }, NOT: { status: "COMPLETED", approvalStatus: "APPROVED" }, store: storeScope(user) },
  });
}

/** Delays report: overdue steps sorted by days overdue. Steps still waiting on an earlier step are
 * marked so (the delay sits with the earlier step). */
export async function delaysReport(user: AccessSubject, dept?: string | null) {
  const today = todayInIndia();
  const stores = await prisma.store.findMany({
    where: { AND: [storeScope(user), { OR: [{ overallStatus: null }, { overallStatus: { notIn: ["LAUNCHED", "DROPPED"] } }] }], modules: { some: { status: { not: "COMPLETED" }, plannedEnd: { lt: today } } } },
    select: { ...trackedStoreSelect, modules: { select: { ...trackedStoreSelect.modules.select, vendorName: true } } },
  });
  const { templates, people } = await trackingContext(prisma);
  const names = Object.fromEntries(templates.map((t) => [t.moduleType, t.displayName]));
  return stores
    .flatMap((s) => {
      const tracked = new Map(trackSteps(s, templates, people, today).map((t) => [t.id, t]));
      return s.modules
        .filter((m) => MODULE_TYPES.includes(m.moduleType) && isOverdue(m.plannedEnd, m.status, today) && (!isDepartment(dept) || !!tracked.get(m.id)?.departments.includes(dept)))
        .map((m) => ({
          id: m.id,
          moduleType: m.moduleType,
          displayName: names[m.moduleType] ?? m.moduleType,
          code: getModuleDefinition(m.moduleType)?.code ?? "",
          ownerTeams: templates.find((t) => t.moduleType === m.moduleType)?.editTeams ?? [],
          status: m.status,
          plannedStart: iso(m.plannedStart),
          plannedEnd: iso(m.plannedEnd),
          daysOverdue: daysOverdue(m.plannedEnd, m.status, today),
          waitingFor: missingPrerequisites(m.moduleType, s.modules).map((r) => names[r] ?? r),
          blockerReason: m.blockerReason,
          vendorName: m.vendorName,
          responsible: m.assignee,
          pendingFrom: tracked.get(m.id)?.pendingFrom ?? null,
          actualStart: iso(m.actualStart),
          tatLabel: tracked.get(m.id)?.tatLabel ?? "",
          store: { id: s.id, storeCode: s.storeCode, name: s.name, city: s.city, state: s.state, ownerName: s.owner.name },
        }));
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue);
}

/** Weekly RAG rollout tracker (SOP slide 11) for the stores the user can see. */
export async function ragReport(user: AccessSubject) {
  return ragRows(storeScope(user));
}

/** Cost report: estimated vs actual per store and per step. */
export async function costReport(user: AccessSubject) {
  const rows = await prisma.storeModule.findMany({
    where: { store: storeScope(user), moduleType: { in: [...MODULE_TYPES] } },
    select: { moduleType: true, estCost: true, actualCost: true, store: { select: { id: true, storeCode: true, name: true, city: true } } },
  });
  const names = await templateNames();
  const byStore = new Map<string, { id: string; storeCode: string; name: string; city: string; est: number; actual: number; modules: Record<string, { est: number; actual: number }> }>();
  const byModule = new Map<string, { moduleType: string; displayName: string; est: number; actual: number }>();
  for (const r of rows) {
    const est = num(r.estCost) ?? 0;
    const actual = num(r.actualCost) ?? 0;
    const s = byStore.get(r.store.id) ?? { ...r.store, est: 0, actual: 0, modules: {} };
    s.est += est;
    s.actual += actual;
    s.modules[r.moduleType] = { est, actual };
    byStore.set(r.store.id, s);
    const m = byModule.get(r.moduleType) ?? { moduleType: r.moduleType, displayName: names[r.moduleType] ?? r.moduleType, est: 0, actual: 0 };
    m.est += est;
    m.actual += actual;
    byModule.set(r.moduleType, m);
  }
  return {
    stores: [...byStore.values()].sort((a, b) => a.storeCode.localeCompare(b.storeCode)),
    modules: [...byModule.values()].sort((a, b) => moduleOrder(a.moduleType) - moduleOrder(b.moduleType)),
    moduleNames: names,
  };
}

export async function templateNames(): Promise<Record<string, string>> {
  const t = await prisma.moduleTemplate.findMany({ select: { moduleType: true, displayName: true } });
  return Object.fromEntries(t.map((x) => [x.moduleType, x.displayName]));
}

export async function storeOwnersInScope(user: AccessSubject) {
  const owners = await prisma.user.findMany({
    where: { role: "STORE_OWNER", ownedStores: { some: storeScope(user) } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return owners;
}

export async function activeStoreOwners() {
  return prisma.user.findMany({ where: { role: "STORE_OWNER", isActive: true }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } });
}

export interface ActivityFilters {
  storeId?: string;
  /** A user id, or "none" for steps nobody is responsible for. */
  person?: string;
  state?: string;
  /** pending: open steps that can be worked on or approved now; overdue: open and past the due date. */
  view?: "all" | "pending" | "overdue" | "completed" | "notstarted";
  /** A department (team key): only the steps it fills in, approves or records after approval. */
  dept?: string;
}

const ACTIVITY_VIEWS = ["all", "pending", "overdue", "completed", "notstarted"] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Activity report filters from the page's or the export's query string. */
export function parseActivityFilters(get: (key: string) => string | null | undefined): ActivityFilters {
  const v = (k: string) => get(k)?.trim() || undefined;
  const view = v("view");
  const uuid = UUID_RE;
  const storeId = v("storeId");
  const person = v("person");
  return {
    storeId: storeId && uuid.test(storeId) ? storeId : undefined,
    person: person === "none" || (person && uuid.test(person)) ? person : undefined,
    state: v("state"),
    view: ACTIVITY_VIEWS.includes(view as (typeof ACTIVITY_VIEWS)[number]) ? (view as ActivityFilters["view"]) : undefined,
    dept: isDepartment(v("dept")) ? v("dept") : undefined,
  };
}

export interface ActivityRow extends TrackedStep {
  store: { id: string; storeCode: string; name: string; city: string; state: string; ownerName: string; overallStatus: OverallStatus | null };
}

/**
 * Activity report (asked for after the 1 Dec 2026 demo): every step of every store the user can
 * see, with its responsible person, who it is pending from, start / due / completion dates, status
 * and TAT, plus each person's completion performance. Dropped stores are left out unless one store
 * is asked for.
 */
export async function activityReport(user: AccessSubject, f: ActivityFilters = {}) {
  const today = todayInIndia();
  const notDropped: Prisma.StoreWhereInput = { OR: [{ overallStatus: null }, { overallStatus: { not: "DROPPED" } }] };
  const and: Prisma.StoreWhereInput[] = [storeScope(user)];
  if (f.storeId) and.push({ id: f.storeId });
  else and.push(notDropped);
  if (f.state && !f.storeId) and.push({ state: f.state });
  const [stores, storeList, ctx] = await Promise.all([
    prisma.store.findMany({ where: { AND: and }, select: trackedStoreSelect, orderBy: { storeCode: "asc" } }),
    prisma.store.findMany({ where: { AND: [storeScope(user), notDropped] }, select: { id: true, storeCode: true, name: true, state: true }, orderBy: { storeCode: "asc" } }),
    trackingContext(prisma),
  ]);
  const all: ActivityRow[] = stores.flatMap((s) =>
    trackSteps(s, ctx.templates, ctx.people, today)
      .filter((t) => !f.dept || t.departments.includes(f.dept))
      .map((t) => ({
        ...t,
        store: { id: s.id, storeCode: s.storeCode, name: s.name, city: s.city, state: s.state, ownerName: s.owner.name, overallStatus: s.overallStatus },
      })),
  );
  const forPerson = (r: ActivityRow) => (f.person === "none" ? !r.done && r.responsible === null : !f.person || r.responsible?.id === f.person || (!r.done && !!r.pendingFrom?.ids.includes(f.person)));
  const view = f.view ?? "all";
  const rows = all.filter((r) => {
    if (!forPerson(r)) return false;
    switch (view) {
      case "pending":
        return !r.done && !r.waitingForEarlier;
      case "overdue":
        return !r.done && r.overdue;
      case "completed":
        return r.tat.kind === "completed" || r.tat.kind === "before_tracker";
      case "notstarted":
        return r.status === "NOT_STARTED";
      default:
        return true;
    }
  });
  const people = new Map<string, string>();
  for (const r of all) {
    if (r.responsible) people.set(r.responsible.id, r.responsible.name);
    r.pendingFrom?.ids.forEach((id, i) => people.set(id, r.pendingFrom!.names[i] ?? ""));
  }
  const perf = performanceByPerson(f.person === "none" ? [] : all.filter(forPerson));
  return {
    rows,
    /** Performance of each person over the stores shown (not limited by the view filter). */
    performance: f.person && f.person !== "none" ? perf.filter((p) => p.id === f.person) : perf,
    /** For the filters: people on the stores shown, every store and state the user can see. */
    people: [...people.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    stores: storeList.map((s) => ({ id: s.id, storeCode: s.storeCode, name: s.name })),
    states: [...new Set(storeList.map((s) => s.state))],
    /** Over the stores shown, whatever the person and view filters. */
    counts: {
      all: all.length,
      unassigned: all.filter((r) => !r.done && !r.responsible).length,
      pending: all.filter((r) => !r.done && !r.waitingForEarlier).length,
      overdue: all.filter((r) => !r.done && r.overdue).length,
    },
  };
}
