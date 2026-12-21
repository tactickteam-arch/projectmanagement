import "server-only";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { canViewStore } from "@/lib/auth/access";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { dateProblem, formatDateOnly, parseDateOnly, todayInIndia } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { hqRecipients, notifyUsers, teamRecipients } from "@/lib/notify";
import { readUpload, storeFile } from "@/lib/services/files";
import { getStoreForUser } from "@/lib/services/stores";
import { storage } from "@/lib/storage";
import { SNAG_CLOSER, STORE_OWNER_TEAM, TEAM_KEYS, teamLabel } from "@/lib/teams";
import { KEY_HANDOVER, SOFT_LAUNCH } from "@/modules";

/**
 * Snag list (decided 21 Nov 2026): defects found at key handover or before the soft launch. Each
 * has a photo, the department that fixes it, one responsible person (decided 14 Dec 2026) and a
 * deadline. The department or the responsible person uploads an "after" photo or video and marks it
 * fixed; Manju ("Closes snags", decided 14 Dec 2026) or HQ closes it after seeing the fix, or sends
 * it back. The soft launch cannot be completed while any snag is not closed.
 */
export const SNAG_STAGES = { KEY_HANDOVER: "At key handover", PRE_LAUNCH: "Before soft launch" } as const;
export type SnagStage = keyof typeof SNAG_STAGES;
const STAGE_MODULE: Record<SnagStage, string> = { KEY_HANDOVER: KEY_HANDOVER, PRE_LAUNCH: SOFT_LAUNCH };
export const SNAG_TEAMS = [STORE_OWNER_TEAM, ...TEAM_KEYS] as const;

const ymd = z.string().superRefine((v, ctx) => {
  const problem = dateProblem(v);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});

export const CreateSnagInput = z.object({
  stage: z.enum(["KEY_HANDOVER", "PRE_LAUNCH"]),
  title: z.string().trim().min(3, "Describe the snag in a few words").max(200),
  details: z.string().trim().max(2000).optional().nullable(),
  team: z.string().refine((t) => (SNAG_TEAMS as readonly string[]).includes(t), "Choose who fixes it"),
  assigneeId: z.uuid({ error: "Choose the person responsible for fixing it" }),
  dueDate: ymd,
});

export const AssignSnagInput = z.object({ assigneeId: z.uuid({ error: "Choose the person responsible for fixing it" }) });

/** The responsible person must be active and able to see the store. */
async function checkAssignee(assigneeId: string, store: { name: string; state: string; ownerId: string }) {
  const u = await prisma.user.findUnique({ where: { id: assigneeId }, select: { id: true, name: true, role: true, regionStates: true, teams: true, isActive: true } });
  if (!u || !u.isActive) throw badRequest("Choose an active user.", { assigneeId: "Choose an active user" });
  if (!canViewStore(u, store)) throw badRequest(`${u.name} cannot see this store. Choose someone who works on ${store.name}.`, { assigneeId: "Cannot see this store" });
  return { id: u.id, name: u.name };
}

async function snagFor(user: CurrentUser, snagId: string) {
  const snag = await prisma.snag.findUnique({ where: { id: snagId } });
  if (!snag) throw notFound("Snag not found");
  const store = await getStoreForUser(user, snag.storeId);
  return { snag, store };
}

async function stageModule(storeId: string, stage: string) {
  const mod = await prisma.storeModule.findUnique({ where: { storeId_moduleType: { storeId, moduleType: STAGE_MODULE[stage as SnagStage] ?? SOFT_LAUNCH } } });
  if (!mod) throw notFound("Step not found");
  return mod;
}

/** Store page list: newest first, open ones on top, with their photos and videos. */
export async function listSnags(user: CurrentUser, storeId: string) {
  const store = await getStoreForUser(user, storeId);
  const rows = await prisma.snag.findMany({
    where: { storeId },
    orderBy: [{ raisedAt: "desc" }],
    include: {
      raisedBy: { select: { name: true } },
      assignee: { select: { id: true, name: true } },
      fixedBy: { select: { name: true } },
      closedBy: { select: { name: true } },
      attachments: { orderBy: { uploadedAt: "asc" }, select: { id: true, fileType: true, fileName: true, tag: true, sizeBytes: true, uploadedAt: true, uploadedById: true } },
    },
  });
  const today = formatDateOnly(todayInIndia());
  const order = { OPEN: 0, FIXED: 1, CLOSED: 2 } as const;
  return rows
    .map((s) => {
      const due = s.dueDate ? formatDateOnly(s.dueDate) : null;
      return {
        id: s.id,
        stage: s.stage as SnagStage,
        title: s.title,
        details: s.details,
        team: s.team,
        teamLabel: teamLabel(s.team),
        assignee: s.assignee,
        dueDate: due,
        overdue: s.status !== "CLOSED" && !!due && due < today,
        status: s.status,
        raisedBy: s.raisedBy.name,
        raisedAt: s.raisedAt.toISOString(),
        fixedBy: s.fixedBy?.name ?? null,
        fixedAt: s.fixedAt?.toISOString() ?? null,
        fixNote: s.fixNote,
        closedBy: s.closedBy?.name ?? null,
        closedAt: s.closedAt?.toISOString() ?? null,
        returnNote: s.returnNote,
        before: s.attachments.filter((a) => a.tag === "snag_before").map((a) => ({ ...a, uploadedAt: a.uploadedAt.toISOString() })),
        after: s.attachments.filter((a) => a.tag === "snag_after").map((a) => ({ ...a, uploadedAt: a.uploadedAt.toISOString() })),
        canFix: s.status !== "CLOSED" && can.fixSnag(user, store, s),
        canClose: s.status === "FIXED" && can.closeSnag(user, store),
        canAssign: s.status !== "CLOSED" && can.assignSnag(user, store, s),
        canDelete: s.status === "OPEN" && (user.role === "SUPER_ADMIN" || (s.raisedById === user.id && !s.fixedAt)),
        canAddBefore: s.status === "OPEN" && (user.role === "SUPER_ADMIN" || s.raisedById === user.id),
      };
    })
    .sort((a, b) => order[a.status] - order[b.status]);
}
export type SnagView = Awaited<ReturnType<typeof listSnags>>[number];

/** POST /api/stores/:id/snags — log a snag (photos are uploaded right after, tag snag_before). */
export async function createSnag(user: CurrentUser, storeId: string, raw: unknown) {
  const store = await getStoreForUser(user, storeId);
  if (!can.raiseSnag(user, store)) throw forbidden();
  if (store.actualLaunchDate) throw conflict("This store has already launched.");
  const input = CreateSnagInput.parse(raw);
  const assignee = await checkAssignee(input.assigneeId, store);
  const mod = await stageModule(storeId, input.stage);
  return prisma.$transaction(async (tx) => {
    const snag = await tx.snag.create({
      data: {
        storeId,
        stage: input.stage,
        title: input.title,
        details: input.details || null,
        team: input.team,
        assigneeId: assignee.id,
        dueDate: parseDateOnly(input.dueDate),
        raisedById: user.id,
      },
    });
    await logActivity(tx, {
      userId: user.id,
      storeId,
      storeModuleId: mod.id,
      action: "snag.raised",
      newValue: { title: input.title, team: teamLabel(input.team), responsible: assignee.name, due: input.dueDate },
    });
    const recipients = [...(await teamRecipients(tx, store, [input.team])), ...(await hqRecipients(tx, store.state, { includeRegional: false }))];
    const message = `${store.name}: new snag (${SNAG_STAGES[input.stage].toLowerCase()}) for ${teamLabel(input.team)} — "${input.title}", fix by ${formatDate(input.dueDate)}.`;
    await notifyUsers(tx, recipients.filter((id) => id !== user.id && id !== assignee.id), { type: "snag_raised", message: `${message} Responsible: ${assignee.name}.`, storeId, storeModuleId: mod.id });
    if (assignee.id !== user.id) await notifyUsers(tx, [assignee.id], { type: "snag_assigned", message: `${message} You are responsible for fixing it.`, storeId, storeModuleId: mod.id });
    return snag;
  });
}

/** POST /api/snags/:id/files — multipart (file, tag snag_before | snag_after). Photos or short videos. */
export async function uploadSnagFile(user: CurrentUser, snagId: string, form: FormData) {
  const { snag, store } = await snagFor(user, snagId);
  if (snag.status === "CLOSED") throw conflict("This snag is closed.");
  const tag = form.get("tag") === "snag_after" ? "snag_after" : "snag_before";
  if (tag === "snag_before" && user.role !== "SUPER_ADMIN" && snag.raisedById !== user.id) throw forbidden("Only the person who logged the snag adds its photos.");
  if (tag === "snag_after" && !can.fixSnag(user, store, snag)) throw forbidden(`Only ${teamLabel(snag.team)}, the responsible person or the person who logged it uploads the fix.`);
  const upload = await readUpload(form, { allowVideo: true });
  const mod = await stageModule(snag.storeId, snag.stage);
  return storeFile(upload, { storeId: store.id, storeModuleId: mod.id, tag, snagId: snag.id, uploadedById: user.id }, (tx, data) => tx.attachment.create({ data }));
}

export const FixSnagInput = z.object({ note: z.string().trim().max(1000).optional().nullable() });

/** POST /api/snags/:id/fixed — the department marks it fixed; needs an "after" photo or video. */
export async function markSnagFixed(user: CurrentUser, snagId: string, raw: unknown) {
  const { snag, store } = await snagFor(user, snagId);
  if (!can.fixSnag(user, store, snag)) throw forbidden(`Only ${teamLabel(snag.team)}, the responsible person or the person who logged it can mark this snag fixed.`);
  if (snag.status !== "OPEN") throw conflict(snag.status === "FIXED" ? "Already marked fixed — waiting to be checked." : "This snag is closed.");
  const input = FixSnagInput.parse(raw ?? {});
  const after = await prisma.attachment.count({ where: { snagId, tag: "snag_after" } });
  if (!after) throw badRequest("Upload an \"after\" photo or video of the fix first.", { after: "Upload a photo or video of the fix" });
  const mod = await stageModule(snag.storeId, snag.stage);
  return prisma.$transaction(async (tx) => {
    // Only from Open, checked in the update itself (a double click marks it fixed once).
    const claimed = await tx.snag.updateMany({ where: { id: snagId, status: "OPEN" }, data: { status: "FIXED", fixedById: user.id, fixedAt: new Date(), fixNote: input.note || null } });
    if (!claimed.count) throw conflict("Already marked fixed — waiting to be checked.");
    const updated = await tx.snag.findUniqueOrThrow({ where: { id: snagId } });
    await logActivity(tx, { userId: user.id, storeId: store.id, storeModuleId: mod.id, action: "snag.fixed", newValue: { title: snag.title } });
    // Manju ("Closes snags") checks and closes it; the person who logged it is told it was fixed.
    const closers = (await teamRecipients(tx, store, [SNAG_CLOSER])).filter((id) => id !== user.id);
    const base = `${store.name}: snag "${snag.title}" marked fixed by ${user.name}`;
    await notifyUsers(tx, closers, { type: "snag_fixed", message: `${base} — check the photo or video and close it.`, storeId: store.id, storeModuleId: mod.id });
    if (snag.raisedById !== user.id && !closers.includes(snag.raisedById)) {
      await notifyUsers(tx, [snag.raisedById], { type: "snag_fixed", message: `${base}; it will be checked and closed.`, storeId: store.id, storeModuleId: mod.id });
    }
    return updated;
  });
}

export const CloseSnagInput = z.object({ decision: z.enum(["close", "send_back"]), note: z.string().trim().max(1000).optional().nullable() });

/** POST /api/snags/:id/decision — close after seeing the fix, or send it back with a reason. */
export async function decideSnag(user: CurrentUser, snagId: string, raw: unknown) {
  const { snag, store } = await snagFor(user, snagId);
  if (!can.closeSnag(user, store)) throw forbidden("Only Manju (\"Closes snags\") or HQ can close a snag.");
  if (snag.status !== "FIXED") throw conflict("Only a snag marked fixed can be closed or sent back.");
  const input = CloseSnagInput.parse(raw);
  if (input.decision === "send_back" && !input.note) throw badRequest("Say what is still wrong.", { note: "Say what is still wrong" });
  const mod = await stageModule(snag.storeId, snag.stage);
  return prisma.$transaction(async (tx) => {
    const closing = input.decision === "close";
    // Only from Fixed, checked in the update itself (two people deciding at once: the first one counts).
    const claimed = await tx.snag.updateMany({
      where: { id: snagId, status: "FIXED" },
      data: closing ? { status: "CLOSED", closedById: user.id, closedAt: new Date() } : { status: "OPEN", returnNote: input.note ?? null, fixedAt: null, fixedById: null },
    });
    if (!claimed.count) throw conflict("This snag was just closed or sent back by someone else.");
    const updated = await tx.snag.findUniqueOrThrow({ where: { id: snagId } });
    await logActivity(tx, { userId: user.id, storeId: store.id, storeModuleId: mod.id, action: closing ? "snag.closed" : "snag.sent_back", newValue: { title: snag.title, note: input.note ?? null } });
    const team = await teamRecipients(tx, store, [snag.team]);
    await notifyUsers(tx, [...team, ...(snag.fixedById ? [snag.fixedById] : []), ...(snag.assigneeId ? [snag.assigneeId] : [])].filter((id) => id !== user.id), {
      type: closing ? "snag_closed" : "snag_sent_back",
      message: closing ? `${store.name}: snag "${snag.title}" closed by ${user.name}.` : `${store.name}: snag "${snag.title}" sent back by ${user.name} — ${input.note}`,
      storeId: store.id,
      storeModuleId: mod.id,
    });
    return updated;
  });
}

/** PATCH /api/snags/:id/assignee — choose or change the person responsible for fixing a snag. */
export async function assignSnag(user: CurrentUser, snagId: string, raw: unknown) {
  const { snag, store } = await snagFor(user, snagId);
  if (!can.assignSnag(user, store, snag)) throw forbidden("Only HQ, the regional manager, a store creator or the person who logged the snag can choose who is responsible.");
  if (snag.status === "CLOSED") throw conflict("This snag is closed.");
  const { assigneeId } = AssignSnagInput.parse(raw);
  if (assigneeId === snag.assigneeId) return;
  const assignee = await checkAssignee(assigneeId, store);
  const before = snag.assigneeId ? await prisma.user.findUnique({ where: { id: snag.assigneeId }, select: { name: true } }) : null;
  const mod = await stageModule(snag.storeId, snag.stage);
  await prisma.$transaction(async (tx) => {
    await tx.snag.update({ where: { id: snagId }, data: { assigneeId: assignee.id } });
    await logActivity(tx, {
      userId: user.id,
      storeId: store.id,
      storeModuleId: mod.id,
      action: "snag.assigned",
      oldValue: { title: snag.title, responsible: before?.name ?? null },
      newValue: { title: snag.title, responsible: assignee.name },
    });
    if (assignee.id !== user.id) {
      await notifyUsers(tx, [assignee.id], {
        type: "snag_assigned",
        message: `${store.name}: you are now responsible for fixing the snag "${snag.title}"${snag.dueDate ? ` (fix by ${formatDate(formatDateOnly(snag.dueDate))})` : ""}.`,
        storeId: store.id,
        storeModuleId: mod.id,
      });
    }
  });
}

/** DELETE /api/snags/:id — logged by mistake: the person who logged it (before any fix) or HQ. */
export async function deleteSnag(user: CurrentUser, snagId: string) {
  const { snag, store } = await snagFor(user, snagId);
  if (user.role !== "SUPER_ADMIN" && (snag.raisedById !== user.id || snag.fixedAt || snag.status !== "OPEN")) throw forbidden("Only the person who logged it can remove it, before it is fixed.");
  const files = await prisma.attachment.findMany({ where: { snagId }, select: { fileUrl: true } });
  const mod = await stageModule(snag.storeId, snag.stage);
  await prisma.$transaction(async (tx) => {
    await tx.snag.delete({ where: { id: snagId } });
    await logActivity(tx, { userId: user.id, storeId: store.id, storeModuleId: mod.id, action: "snag.removed", oldValue: { title: snag.title } });
  });
  for (const f of files) await storage.remove(f.fileUrl);
}

