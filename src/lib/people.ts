import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { canViewStore } from "@/lib/auth/access";
import { prisma } from "@/lib/db";
import { defaultAssignee, type Person } from "@/lib/responsibility";
import { departmentsOf, teamsLabel } from "@/lib/teams";

type Db = Pick<Prisma.TransactionClient, "user">;

/** Active users (with their teams and states), for team lookups and the responsible-person list. */
export async function activePeople(db: Db = prisma): Promise<Person[]> {
  return db.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, role: true, teams: true, regionStates: true },
    orderBy: { name: "asc" },
  });
}

/** People who can be made responsible for a step of this store: everyone active who can see it. */
export function assignablePeople(people: readonly Person[], store: { state: string; ownerId: string }) {
  return people
    .filter((p) => canViewStore({ id: p.id, role: p.role, regionStates: p.regionStates, teams: p.teams }, store))
    .map((p) => ({
      id: p.id,
      name: p.name,
      /** Departments ("STORE_OWNER" for the store's owner), to list a step's own team first. */
      teams: p.role === "STORE_OWNER" ? ["STORE_OWNER"] : departmentsOf(p.teams),
      label: p.role === "STORE_OWNER" ? "Store owner" : p.role === "SUPER_ADMIN" ? "HQ" : teamsLabel(p.teams) || (p.role === "REGIONAL_MANAGER" ? "Regional Manager" : "No team"),
    }));
}
export type AssignablePerson = ReturnType<typeof assignablePeople>[number];

/** Responsible person for each step of a new store (see defaultAssignee): module type → user id. */
export function defaultAssignees(
  people: readonly Person[],
  store: { state: string; ownerId: string },
  templates: readonly { moduleType: string; editTeams: readonly string[] }[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of templates) {
    const id = defaultAssignee(people, store, t.editTeams);
    if (id) out.set(t.moduleType, id);
  }
  return out;
}
