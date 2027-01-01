import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Shorter than an uptime monitor's own patience, so a database that hangs reads as down. */
const PING_TIMEOUT_MS = 5_000;

/**
 * For an uptime monitor, which has no login: does the app reach its database? Answers the
 * verdict and nothing else — what went wrong is in the log, not for anybody who asks. 503
 * when it does not, which is what a monitor alerts on.
 */
export async function GET() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ok = true;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer in ${PING_TIMEOUT_MS} ms`)), PING_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    ok = false;
    console.error(JSON.stringify({ event: "health_database_down", error: String(error) }));
  } finally {
    clearTimeout(timer);
  }
  return NextResponse.json({ status: ok ? "ok" : "down" }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
