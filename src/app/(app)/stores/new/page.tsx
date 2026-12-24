import { CreateStoreForm } from "@/components/create-store-form";
import { PageHeader } from "@/components/page-header";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db";
import { activeStoreOwners } from "@/lib/queries";
import { midwaySteps } from "@/lib/midway-steps";
import { getModuleDefinition, STAGE_COLUMNS } from "@/modules";

export const metadata = { title: "Add store" };

export default async function NewStorePage() {
  const user = await requirePageUser(["SUPER_ADMIN", "REGIONAL_MANAGER", "TEAM_MEMBER"]);
  if (!can.createStore(user)) redirect("/hq");
  const owners = await activeStoreOwners();
  // HQ can add a store that is already part-way through its launch (23 Dec 2026 meeting).
  let partWay = null;
  if (can.addStorePartWay(user)) {
    const names = new Map((await prisma.moduleTemplate.findMany({ select: { moduleType: true, displayName: true } })).map((t) => [t.moduleType, t.displayName]));
    const steps = midwaySteps().map((s) => {
      const d = getModuleDefinition(s.moduleType);
      return { moduleType: s.moduleType, code: d?.code ?? "", name: names.get(s.moduleType) ?? d?.displayName ?? s.moduleType, needs: [...s.needs], requires: [...(d?.requires ?? [])] };
    });
    partWay = { steps, groups: STAGE_COLUMNS.filter((c) => c.key !== "7").map((c) => ({ title: c.title, types: [...c.types] })) };
  }
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Dashboard", href: "/hq" }, { label: "Add store" }]}
        title="Add store"
        description="Creates the store with all 21 launch steps and assigns it to its store owner. Step 1, Location filing, starts right away."
      />
      <CreateStoreForm owners={owners} partWay={partWay} />
    </>
  );
}
