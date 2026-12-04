import "server-only";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { canViewStore } from "@/lib/auth/access";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db";
import { badRequest, forbidden } from "@/lib/errors";
import { notifyUsers } from "@/lib/notify";
import { getModuleById } from "@/lib/services/modules";

export const AssignInput = z.object({ assigneeId: z.uuid().nullable() });

/** PATCH /api/modules/:id/assignee — HQ, the regional manager or a store creator sets (or clears)
 * the person responsible for a step. The new person is told. */
export async function assignModule(user: CurrentUser, moduleId: string, raw: unknown) {
  const { store, mod } = await getModuleById(user, moduleId);
  if (!can.assignSteps(user, store)) throw forbidden("Only HQ, the regional manager or a store creator can choose who is responsible.");
  const { assigneeId } = AssignInput.parse(raw);
  if (assigneeId === mod.assigneeId) return;

  let assignee: { id: string; name: string } | null = null;
  if (assigneeId) {
    const u = await prisma.user.findUnique({ where: { id: assigneeId }, select: { id: true, name: true, role: true, regionStates: true, teams: true, isActive: true } });
    if (!u || !u.isActive) throw badRequest("Choose an active user.", { assigneeId: "Choose an active user" });
    if (!canViewStore(u, store)) throw badRequest(`${u.name} cannot see this store. Choose someone who works on ${store.name}.`, { assigneeId: "Cannot see this store" });
    assignee = { id: u.id, name: u.name };
  }
  const template = await prisma.moduleTemplate.findUnique({ where: { moduleType: mod.moduleType }, select: { displayName: true } });
  const stepName = template?.displayName ?? mod.moduleType;
  const before = mod.assigneeId ? await prisma.user.findUnique({ where: { id: mod.assigneeId }, select: { name: true } }) : null;

  await prisma.$transaction(async (tx) => {
    await tx.storeModule.update({ where: { id: mod.id }, data: { assignee: assignee ? { connect: { id: assignee.id } } : { disconnect: true } } });
    await logActivity(tx, {
      userId: user.id,
      storeId: store.id,
      storeModuleId: mod.id,
      action: "module.assigned",
      oldValue: { responsible: before?.name ?? null },
      newValue: { responsible: assignee?.name ?? null },
    });
    if (assignee && assignee.id !== user.id) {
      await notifyUsers(tx, [assignee.id], {
        type: "step_assigned",
        message: `${store.name} (${store.storeCode}): you are now responsible for ${stepName}.`,
        storeId: store.id,
        storeModuleId: mod.id,
      });
    }
  });
}
