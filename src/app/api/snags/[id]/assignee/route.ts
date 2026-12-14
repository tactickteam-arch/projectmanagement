import { NextResponse } from "next/server";
import { handle, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/auth/dal";
import { assignSnag } from "@/lib/services/snags";

/** PATCH /api/snags/:id/assignee — { assigneeId }: choose or change the person responsible for fixing the snag. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/snags/[id]/assignee">) {
  return handle(async () => {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await assignSnag(user, id, await readJson(request));
    return NextResponse.json({ ok: true });
  });
}
