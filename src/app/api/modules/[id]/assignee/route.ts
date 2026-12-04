import { NextResponse } from "next/server";
import { handle, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/auth/dal";
import { assignModule } from "@/lib/services/assignments";

/** PATCH /api/modules/:id/assignee — { assigneeId: uuid | null }: choose the person responsible for the step. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/modules/[id]/assignee">) {
  return handle(async () => {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await assignModule(user, id, await readJson(request));
    return NextResponse.json({ ok: true });
  });
}
