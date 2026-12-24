import "server-only";
import { z } from "zod";
import type { Floor, Prisma } from "@/generated/prisma/client";
import { diff, logActivity } from "@/lib/activity";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { addDays, dateProblem, formatDateOnly, parseDateOnly, todayInIndia } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { FLOOR_OTHER_MAX, FLOOR_VALUES, legacyFloor, sortFloors, storeFloors } from "@/lib/floors";
import { isStateCode } from "@/lib/india-states";
import { midwayProblems } from "@/lib/midway";
import { midwaySteps } from "@/lib/midway-steps";
import { hqRecipients, notifyUsers, teamRecipients, teamRecipientsFor } from "@/lib/notify";
import { activePeople, defaultAssignees } from "@/lib/people";
import { defaultExpectedKey, planFrom, rolloutTarget } from "@/lib/scheduling";
import { getTargetLaunchOffsetDays } from "@/lib/settings";
import { computeOverallStatus, OVERALL_STATUS_LABELS } from "@/lib/status";
import { formatStoreCode, serialFromCode } from "@/lib/store-code";
import { MODULE_DEFINITIONS } from "@/modules";

type Tx = Prisma.TransactionClient;

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
const optionalDate = z
  .string()
  .superRefine((v, ctx) => {
    const problem = dateProblem(v);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  })
  .optional()
  .nullable()
  .transform((v) => (v ? parseDateOnly(v) : null));

const masterFields = {
  name: z.string().trim().min(2, "Store name is required").max(120),
  area: optionalText(120),
  pincode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "PIN code must be 6 digits")
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
  address: optionalText(500),
  lat: z.number().min(6).max(38).optional().nullable(),
  lng: z.number().min(68).max(98).optional().nullable(),
  storeType: z.enum(["OWN", "FRANCHISE"]).optional().nullable(),
  carpetAreaSqft: z.number().int().min(1).max(100000).optional().nullable(),
  /** Every floor the store occupies (asked for after the 1 Dec 2026 demo). */
  floors: z.array(z.enum(FLOOR_VALUES as [Floor, ...Floor[]], { error: "Choose a valid floor" })).max(FLOOR_VALUES.length).optional(),
  /** Required when floors has OTHER, e.g. "Mezzanine". */
  floorOther: optionalText(FLOOR_OTHER_MAX),
  /** Legacy single floor (earlier app version); used only when `floors` is not sent. */
  floor: z.enum(FLOOR_VALUES as [Floor, ...Floor[]]).optional().nullable(),
  targetLaunchDate: optionalDate,
};

const OTHER_FLOOR_MESSAGE = "Describe the other floor (e.g. Mezzanine, Basement, Terrace)";

/**
 * Floors to save: the sorted list, the "Other" description (only with OTHER), and the legacy single
 * floor kept in step for older deployments. `current` is the stored store when editing; returns
 * undefined when the request does not touch the floors.
 */
function floorData(
  input: { floors?: Floor[]; floorOther?: string | null; floor?: Floor | null },
  current?: { floors: Floor[]; floor: Floor | null; floorOther: string | null },
): { floors: Floor[]; floorOther: string | null; floor: Floor | null } | undefined {
  if (input.floors === undefined && input.floor === undefined && input.floorOther === undefined) return undefined;
  const floors = sortFloors(input.floors ?? (input.floor !== undefined ? (input.floor ? [input.floor] : []) : current ? storeFloors(current) : []));
  const other = input.floorOther !== undefined ? input.floorOther : (current?.floorOther ?? null);
  if (floors.includes("OTHER") && !other) throw badRequest(OTHER_FLOOR_MESSAGE, { floorOther: OTHER_FLOOR_MESSAGE });
  return { floors, floorOther: floors.includes("OTHER") ? other : null, floor: legacyFloor(floors) };
}

export const CreateStoreInput = z.object({
  ...masterFields,
  state: z.string().refine(isStateCode, "Choose a state"),
  city: z.string().trim().min(2, "City is required").max(80),
  ownerId: z.uuid().optional(),
  /** Adding a store part-way (HQ only): the steps already done before the tracker. */
  doneSteps: z
    .array(z.object({ moduleType: z.string().trim().min(1).max(40), completedOn: z.string().trim().max(10).optional().nullable().transform((v) => v || null) }))
    .max(40)
    .optional(),
  /** Expected keys from the MOU, for a store added part-way whose keys are not received yet. */
  expectedKeyDate: z.string().trim().max(10).optional().nullable().transform((v) => v || null),
});

const BEFORE_TRACKER_NOTE = "Done before the store was added to the tracker.";

/** The soft launch date is recorded by the Stage 7 step, the key handover date by RK's approval. */
export const UpdateStoreInput = z.object({
  ...masterFields,
  name: masterFields.name.optional(),
}).partial();

/** Loads a store the user may see, or throws 404 (never reveals other stores exist). */
export async function getStoreForUser(user: CurrentUser, storeId: string) {
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  if (!store || !can.viewStore(user, store)) throw notFound("Store not found");
  return store;
}

/** Advisory lock key for allocating store codes. */
const STORE_CODE_LOCK = 72_640_001;

/** POST /api/stores — creates the store and one row per launch step from the templates. */
export async function createStore(user: CurrentUser, raw: unknown) {
  if (!can.createStore(user)) throw forbidden();
  const input = CreateStoreInput.parse(raw);
  const floors = floorData(input) ?? { floors: [], floorOther: null, floor: null };

  // Manju / RK (or HQ) create the store and assign it to its store owner.
  if (!input.ownerId) throw badRequest("Choose the store owner.", { ownerId: "Choose the store owner" });
  const owner = await prisma.user.findUnique({ where: { id: input.ownerId } });
  if (!owner || owner.role !== "STORE_OWNER" || !owner.isActive) throw badRequest("The selected owner is not an active store owner.");
  const ownerId = owner.id;

  const templates = await prisma.moduleTemplate.findMany({ orderBy: { sortOrder: "asc" } });
  if (templates.length === 0) throw conflict("Module templates are missing. Run the database seed.");
  const day1 = todayInIndia();

  // A store already part-way through the launch (HQ only): checked against the step rules.
  const doneSteps = input.doneSteps ?? [];
  const partWay = doneSteps.length > 0 || input.expectedKeyDate !== null;
  if (partWay && !can.addStorePartWay(user)) throw forbidden("Only HQ can add a store that is already part-way through the launch.");
  const doneOn = new Map(doneSteps.map((d) => [d.moduleType, d.completedOn]));
  if (partWay) {
    const errors: Record<string, string> = {};
    for (const d of doneSteps) {
      const problem = d.completedOn ? dateProblem(d.completedOn) : null;
      if (problem) errors[`date.${d.moduleType}`] = problem;
    }
    const keyProblem = input.expectedKeyDate ? dateProblem(input.expectedKeyDate) : null;
    if (keyProblem) errors.expectedKeyDate = keyProblem;
    if (!Object.keys(errors).length) {
      const names = Object.fromEntries(templates.map((t) => [t.moduleType, t.displayName]));
      Object.assign(errors, midwayProblems({ done: doneSteps, expectedKeyDate: input.expectedKeyDate }, midwaySteps(), formatDateOnly(day1), names));
    }
    if (Object.keys(errors).length) throw badRequest(errors._ ?? Object.values(errors)[0], errors);
  }
  const keysOn = doneOn.get("KEY_HANDOVER") ?? null;
  const day0 = keysOn ? parseDateOnly(keysOn) : null;
  const expectedKeys = day0 ?? (input.expectedKeyDate ? parseDateOnly(input.expectedKeyDate) : null);

  // 13-week chart (slide 10): week 1 starts today; keys planned for week 8 until the MOU sheet
  // gives the expected date; soft launch in week 13. A store added after its keys is planned from
  // its Day 0, like any store whose keys were accepted.
  const plans = new Map(
    [
      ...planFrom("created", day1, templates),
      ...planFrom("expectedKey", expectedKeys ?? defaultExpectedKey(day1), templates),
      ...(day0 ? planFrom("handover", day0, templates) : []),
    ].map((p) => [p.moduleType, p]),
  );
  const targetLaunchDate = input.targetLaunchDate ?? (day0 ? addDays(day0, await getTargetLaunchOffsetDays()) : rolloutTarget(day1));
  const at = new Date();
  const doneData = (moduleType: string): Prisma.StoreModuleCreateWithoutStoreInput | null => {
    if (!doneOn.has(moduleType)) return null;
    const on = doneOn.get(moduleType) ?? null;
    const marker = { by: user.name, at: at.toISOString(), completedOn: on };
    const details: Record<string, unknown> = { beforeTracker: marker };
    if (moduleType === "TOKEN_ADVANCE") details.payment = { paidOn: on, recordedBy: user.name, recordedAt: at.toISOString(), beforeTracker: true };
    if (moduleType === "KEY_HANDOVER") details.handoverDate = on;
    if (moduleType === "LOCATION_FILING" && expectedKeys) details.keyHandoverDate = formatDateOnly(expectedKeys);
    return {
      moduleType,
      status: "COMPLETED",
      approvalStatus: "APPROVED",
      approvalComment: BEFORE_TRACKER_NOTE,
      approvedAt: at,
      completedAt: on ? new Date(`${on}T12:00:00+05:30`) : at,
      actualEnd: on ? parseDateOnly(on) : null,
      details: details as Prisma.InputJsonValue,
    };
  };
  // Each step's responsible person, where only one person can do it (see defaultAssignee).
  const assignees = defaultAssignees(await activePeople(), { state: input.state, ownerId }, templates);

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        // One store code at a time: stores created at the same moment queue here for a few ms
        // instead of picking the same next number (the lock ends with the transaction).
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${STORE_CODE_LOCK}::bigint)`;
        const codes = await tx.store.findMany({ select: { storeCode: true } });
        const next = codes.reduce((max, s) => Math.max(max, serialFromCode(s.storeCode)), 0) + 1 + attempt;
        const store = await tx.store.create({
          data: {
            storeCode: formatStoreCode(input.state, input.city, next),
            name: input.name,
            state: input.state,
            city: input.city,
            area: input.area,
            pincode: input.pincode ?? null,
            address: input.address,
            lat: input.lat ?? null,
            lng: input.lng ?? null,
            storeType: input.storeType ?? null,
            carpetAreaSqft: input.carpetAreaSqft ?? null,
            ...floors,
            targetLaunchDate,
            expectedKeyDate: expectedKeys,
            keyHandoverDate: day0,
            ownerId,
            modules: {
              create: templates.map((t) => ({
                moduleType: t.moduleType,
                updatedById: user.id,
                assigneeId: assignees.get(t.moduleType) ?? null,
                plannedStart: doneOn.has(t.moduleType) ? null : (plans.get(t.moduleType)?.plannedStart ?? null),
                plannedEnd: doneOn.has(t.moduleType) ? null : (plans.get(t.moduleType)?.plannedEnd ?? null),
                ...doneData(t.moduleType),
                ...(t.moduleType === "LOCATION_FILING" && expectedKeys && !doneOn.has(t.moduleType) ? { details: { keyHandoverDate: formatDateOnly(expectedKeys) } } : {}),
              })),
            },
          },
        });
        await logActivity(tx, {
          userId: user.id,
          storeId: store.id,
          action: "store.created",
          newValue: { storeCode: store.storeCode, name: store.name, ...(partWay ? { addedPartWay: true, stepsDoneBefore: doneSteps.length } : {}) },
        });
        if (ownerId !== user.id) {
          const note = partWay ? ` It was added part-way: ${doneSteps.length} of ${templates.length} steps were already done.` : "";
          await notifyUsers(tx, [ownerId], { type: "store_assigned", message: `You have been assigned a new store: ${store.name} (${store.storeCode}).${note}`, storeId: store.id });
        }
        if (partWay) await afterPartWayAdd(tx, store, templates, doneOn, user.id);
        return store;
      });
    } catch (e) {
      if (attempt < 2 && (e as { code?: string }).code === "P2002") continue; // store code collision — retry
      throw e;
    }
  }
  throw conflict("Could not allocate a store code. Please try again.");
}

/**
 * After a store is added part-way: one log line per step done before the tracker, the teams of the
 * steps that can start now are told so, and the overall status is worked out from the done steps.
 */
async function afterPartWayAdd(
  tx: Tx,
  store: { id: string; name: string; storeCode: string; state: string; ownerId: string },
  templates: readonly { moduleType: string; displayName: string; editTeams: string[] }[],
  doneOn: ReadonlyMap<string, string | null>,
  userId: string,
) {
  const modules = await tx.storeModule.findMany({ where: { storeId: store.id }, select: { id: true, moduleType: true, assigneeId: true } });
  for (const m of modules) {
    if (!doneOn.has(m.moduleType)) continue;
    await logActivity(tx, { userId, storeId: store.id, storeModuleId: m.id, action: "module.done_before_tracker", newValue: { completedOn: doneOn.get(m.moduleType) ?? null } });
  }
  const startable = MODULE_DEFINITIONS.filter((d) => !doneOn.has(d.moduleType) && d.requires.every((r) => doneOn.has(r)));
  const recipients = await teamRecipientsFor(tx, store, templates.flatMap((t) => t.editTeams));
  const notes: Prisma.NotificationCreateManyInput[] = [];
  for (const d of startable) {
    const t = templates.find((x) => x.moduleType === d.moduleType);
    const m = modules.find((x) => x.moduleType === d.moduleType);
    if (!t || !m) continue;
    const message = `${store.name} (${store.storeCode}) was added part-way, with ${doneOn.size} of ${templates.length} steps already done. ${t.displayName} can start now.`;
    for (const id of new Set([...recipients(t.editTeams), ...(m.assigneeId ? [m.assigneeId] : [])])) {
      if (id !== userId) notes.push({ userId: id, type: "step_unlocked", message, storeId: store.id, storeModuleId: m.id });
    }
  }
  if (notes.length) await tx.notification.createMany({ data: notes });
  await recalcStoreStatus(tx, store.id, userId);
}

/** PATCH /api/stores/:id — master fields. State and city are fixed once the store code exists. */
export async function updateStore(user: CurrentUser, storeId: string, raw: unknown) {
  const store = await getStoreForUser(user, storeId);
  if (!can.editStoreMaster(user, store)) throw forbidden();
  const input = UpdateStoreInput.parse(raw);

  const FLOOR_KEYS = ["floors", "floorOther", "floor"];
  const floors = floorData(input, store);
  const data = {
    ...Object.fromEntries(Object.entries(input).filter(([k, v]) => v !== undefined && !FLOOR_KEYS.includes(k))),
    ...(floors ?? {}),
  } as Prisma.StoreUpdateInput;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.store.update({ where: { id: storeId }, data });
    // The legacy single floor is not logged; the floor list is.
    const logged = Object.fromEntries(Object.entries(data).filter(([k]) => k !== "floor"));
    const d = diff({ ...store, floors: storeFloors(store) } as unknown as Record<string, unknown>, logged);
    if (d) await logActivity(tx, { userId: user.id, storeId, action: "store.updated", ...d });
    await recalcStoreStatus(tx, storeId, user.id);
    return updated;
  });
}

/** POST /api/stores/:id/status — HQ sets On Hold / Dropped, or resumes automatic status. */
export const StatusOverrideInput = z.object({ status: z.enum(["ON_HOLD", "DROPPED", "AUTO"]) });

export async function overrideStatus(user: CurrentUser, storeId: string, raw: unknown) {
  if (!can.overrideStatus(user)) throw forbidden();
  const store = await getStoreForUser(user, storeId);
  const { status } = StatusOverrideInput.parse(raw);
  return prisma.$transaction(async (tx) => {
    const before = store.overallStatus;
    if (status === "AUTO") {
      await tx.store.update({ where: { id: storeId }, data: { overallStatus: null } });
      await recalcStoreStatus(tx, storeId, user.id, { force: true });
    } else {
      await tx.store.update({ where: { id: storeId }, data: { overallStatus: status } });
    }
    const after = (await tx.store.findUniqueOrThrow({ where: { id: storeId } })).overallStatus;
    await logActivity(tx, { userId: user.id, storeId, action: "store.status_override", oldValue: { overallStatus: before }, newValue: { overallStatus: after } });
    await notifyUsers(tx, [store.ownerId], {
      type: "store_status",
      message: `HQ changed ${store.name} to ${after ? OVERALL_STATUS_LABELS[after] : "automatic status"}.`,
      storeId,
    });
  });
}

/** PATCH /api/stores/:id/owner — SuperAdmin reassigns a store. */
export async function reassignOwner(user: CurrentUser, storeId: string, raw: unknown) {
  if (!can.assignStores(user)) throw forbidden();
  const store = await getStoreForUser(user, storeId);
  const { ownerId } = z.object({ ownerId: z.uuid() }).parse(raw);
  const owner = await prisma.user.findUnique({ where: { id: ownerId } });
  if (!owner || owner.role !== "STORE_OWNER" || !owner.isActive) throw badRequest("Choose an active store owner.");
  if (owner.id === store.ownerId) return;
  await prisma.$transaction(async (tx) => {
    await tx.store.update({ where: { id: storeId }, data: { ownerId } });
    await logActivity(tx, { userId: user.id, storeId, action: "store.owner_changed", oldValue: { ownerId: store.ownerId }, newValue: { ownerId, ownerName: owner.name } });
    await notifyUsers(tx, [ownerId], { type: "store_assigned", message: `You have been assigned ${store.name} (${store.storeCode}).`, storeId });
  });
}

/** Recomputes overall status from step states; notifies HQ and Sales when every department is green. */
export async function recalcStoreStatus(tx: Tx, storeId: string, userId: string | null, opts: { force?: boolean } = {}) {
  const store = await tx.store.findUniqueOrThrow({ where: { id: storeId } });
  const modules = await tx.storeModule.findMany({ where: { storeId }, select: { moduleType: true, status: true, approvalStatus: true, details: true } });
  const next = computeOverallStatus(opts.force ? { ...store, overallStatus: null } : store, modules);
  if (next === store.overallStatus && !opts.force) return next;
  await tx.store.update({ where: { id: storeId }, data: { overallStatus: next } });
  if (next !== store.overallStatus) {
    await logActivity(tx, { userId, storeId, action: "store.status_auto", oldValue: { overallStatus: store.overallStatus }, newValue: { overallStatus: next } });
    if (next === "READY_FOR_LAUNCH") {
      const recipients = [...(await hqRecipients(tx, store.state, { includeRegional: false })), ...(await teamRecipients(tx, store, ["SALES", "STORE_OWNER"]))];
      await notifyUsers(tx, recipients, {
        type: "ready_for_launch",
        message: `${store.name} (${store.storeCode}): all departments green — ready for soft launch.`,
        storeId,
      });
    }
  }
  return next;
}
