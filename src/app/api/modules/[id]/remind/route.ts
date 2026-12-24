import { NextResponse } from "next/server";
import { handle, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/auth/dal";
import { sendReminder } from "@/lib/services/reminders";

/** POST /api/modules/:id/remind — { note?: string }: remind whoever the step is pending with now. */
export async function POST(request: Request, ctx: RouteContext<"/api/modules/[id]/remind">) {
  return handle(async () => {
    const user = await requireApiUser(["SUPER_ADMIN", "REGIONAL_MANAGER", "TEAM_MEMBER"]);
    const { id } = await ctx.params;
    return NextResponse.json(await sendReminder(user, id, await readJson(request).catch(() => ({}))));
  });
}
