/**
 * `npm run db:assign-steps` — after the 4 Dec 2026 migration (responsible person per step), fill in
 * a responsible person on the steps of existing stores that have none. Dry run by default: it prints
 * what it would do. Add `-- --apply` to write.
 *
 * - Open steps: the one person who can do the step (see defaultAssignee in src/lib/responsibility.ts).
 * - Completed steps: the person who last updated the step, if they are (still) in its team;
 *   otherwise the same default as open steps.
 * Steps where nobody is clear are left for HQ, the regional manager or a store creator to choose
 * on the store's "Responsibility & TAT" tab. Steps that already have a responsible person are not
 * touched, so it is safe to run again.
 */
import "dotenv/config";
import { createPrismaClient } from "../src/lib/prisma-factory";
import { defaultAssignee, teamMembers, type Person } from "../src/lib/responsibility";
import { MODULE_TYPES } from "../src/modules";

const apply = process.argv.includes("--apply");
const prisma = createPrismaClient();

async function main() {
  const [templates, people, stores] = await Promise.all([
    prisma.moduleTemplate.findMany({ select: { moduleType: true, displayName: true, editTeams: true } }),
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, role: true, teams: true, regionStates: true } }) as Promise<Person[]>,
    prisma.store.findMany({
      select: {
        id: true,
        storeCode: true,
        name: true,
        state: true,
        ownerId: true,
        modules: { where: { assigneeId: null }, select: { id: true, moduleType: true, status: true, updatedById: true } },
      },
      orderBy: { storeCode: "asc" },
    }),
  ]);
  const byType = new Map(templates.map((t) => [t.moduleType, t]));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  let assigned = 0;
  let left = 0;
  for (const s of stores) {
    const lines: string[] = [];
    for (const m of s.modules) {
      const t = byType.get(m.moduleType);
      if (!t || !MODULE_TYPES.includes(m.moduleType)) continue;
      let who: string | null = null;
      if (m.status === "COMPLETED" && m.updatedById && teamMembers(people, s, t.editTeams).some((p) => p.id === m.updatedById)) who = m.updatedById;
      who ??= defaultAssignee(people, s, t.editTeams);
      if (!who) {
        left++;
        lines.push(`  - ${t.displayName}: left unassigned (${teamMembers(people, s, t.editTeams).length} people could do it)`);
        continue;
      }
      assigned++;
      lines.push(`  + ${t.displayName}: ${nameOf.get(who)}`);
      if (apply) await prisma.storeModule.update({ where: { id: m.id }, data: { assigneeId: who } });
    }
    if (lines.length) console.log(`${s.storeCode} · ${s.name}\n${lines.join("\n")}`);
  }
  console.log(`\n${apply ? "Assigned" : "Would assign"} ${assigned} steps; ${left} left for HQ to choose.${apply ? "" : " Dry run — run with -- --apply to write."}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
