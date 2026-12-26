import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { recordVisit } from "@/lib/usage";

export const dynamic = "force-dynamic";

/**
 * The app is in view (`VisitPing`): today is a day this person used it, on the team on
 * screen. Takes nothing from the browser — who, which team and which day are decided here.
 * A super admin looking into a team they are not on is not one of its users.
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user?.teamId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.teamRole) await recordVisit(user.teamId, user.id);
  return NextResponse.json({ ok: true });
}
