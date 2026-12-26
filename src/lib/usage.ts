import { prisma } from "./prisma";
import { teamDb } from "./team-db";
import { formatInZone } from "./time";

/**
 * How much the app is used, for the super admin's "Statistik" tab. It counts across every
 * team on purpose, so it reads with `prisma` directly — and it answers with totals only,
 * never with who: that is what `/privatliv` promises. The demo team is left out.
 */

/** How long a visit is kept: a year, so a season can be held against the one before. */
export const KEEP_VISIT_DAYS = 365;
/** How many days the chart draws. */
export const CHART_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The day `back` days before `now` on the team's clock, "yyyy-MM-dd". */
export function dayKey(now: Date, back = 0): string {
  // Counted from the date itself at noon UTC, so a day of 23 or 25 hours is still one day.
  const noon = new Date(`${formatInZone(now, "yyyy-MM-dd")}T12:00:00Z`);
  return new Date(noon.getTime() - back * DAY_MS).toISOString().slice(0, 10);
}

/** Notes that somebody had the app open today. Twice in a day is once. */
export async function recordVisit(teamId: string, userId: string, now: Date = new Date()) {
  await teamDb(teamId).visit.createMany({ data: [{ teamId, userId, day: dayKey(now) }], skipDuplicates: true });
}

/** The daily job's sweep: visits older than `KEEP_VISIT_DAYS`, on every team. */
export async function clearOldVisits(now: Date = new Date()) {
  const { count } = await prisma.visit.deleteMany({ where: { day: { lt: dayKey(now, KEEP_VISIT_DAYS) } } });
  return count;
}

type Seen = { userId: string; teamId: string; day: string };
type OnTeam = { userId: string; teamId: string; push: boolean };

/** People, each counted once however many teams they are on. */
const people = (rows: { userId: string }[]) => new Set(rows.map((r) => r.userId)).size;

/** The visits of the last 30 days, counted up: per day, in all, and per team. */
export function countVisits(visits: Seen[], members: OnTeam[], teams: { id: string; name: string }[], now: Date) {
  const since = (days: number) => dayKey(now, days - 1);
  // Somebody who has left still used the app that day (the chart), but is not one of today's members.
  const memberKeys = new Set(members.map((m) => `${m.teamId}:${m.userId}`));
  const current = visits.filter((v) => memberKeys.has(`${v.teamId}:${v.userId}`));
  const active = (rows: Seen[], days: number) => people(rows.filter((v) => v.day >= since(days)));
  return {
    people: people(members),
    push: people(members.filter((m) => m.push)),
    today: active(current, 1),
    week: active(current, 7),
    month: active(current, 30),
    days: Array.from({ length: CHART_DAYS }, (_, i) => {
      const day = dayKey(now, CHART_DAYS - 1 - i);
      return { day, active: people(visits.filter((v) => v.day === day)) };
    }),
    teams: teams.map((team) => {
      const on = members.filter((m) => m.teamId === team.id);
      const seen = current.filter((v) => v.teamId === team.id);
      return {
        ...team,
        members: on.length,
        push: on.filter((m) => m.push).length,
        week: active(seen, 7),
        month: active(seen, 30),
      };
    }),
  };
}

/** What people do in the app, in the order the tab lists it. */
export const ACTIVITY_KINDS = [
  { kind: "signup", label: "Tilmeldinger og afbud" },
  { kind: "chat", label: "Chatbeskeder" },
  { kind: "post", label: "Opslag" },
  { kind: "comment", label: "Kommentarer" },
  { kind: "reaction", label: "Reaktioner" },
  { kind: "fine", label: "Bøder givet" },
  { kind: "challenge", label: "Udfordringer" },
] as const;

type ActivityRow = { kind: string; count: number; people: number; before: number };

/** What was done in the last 7 days, by how many, and how much in the 7 before. */
async function activity(now: Date) {
  // The columns are timestamps in UTC with no zone, so what they are held against is too,
  // whatever zone the database session is in.
  const from = new Date(now.getTime() - 14 * DAY_MS).toISOString();
  const mid = new Date(now.getTime() - 7 * DAY_MS).toISOString();
  const rows = await prisma.$queryRaw<ActivityRow[]>`
    WITH "span" AS (
      SELECT ${from}::timestamptz AT TIME ZONE 'UTC' AS "from", ${mid}::timestamptz AT TIME ZONE 'UTC' AS "mid"
    ), "done" AS (
      SELECT 'signup' AS "kind", "userId" AS "who", "updatedAt" AS "at" FROM "ActivitySignup"
      UNION ALL SELECT 'chat', "authorId", "createdAt" FROM "ChatMessage"
      UNION ALL SELECT 'post', "authorId", "createdAt" FROM "Post"
      UNION ALL SELECT 'comment', "authorId", "createdAt" FROM "PostComment"
      UNION ALL SELECT 'comment', "authorId", "createdAt" FROM "ActivityComment"
      UNION ALL SELECT 'reaction', "userId", "createdAt" FROM "Reaction"
      -- A settled challenge writes two fines of its own; it is counted as the challenge.
      UNION ALL SELECT 'fine', "issuedById", "createdAt" FROM "Fine" WHERE "challengeId" IS NULL
      UNION ALL SELECT 'challenge', "reportedById", "createdAt" FROM "Challenge"
    )
    SELECT "kind",
      (COUNT(*) FILTER (WHERE "at" >= "mid"))::int AS "count",
      (COUNT(DISTINCT "who") FILTER (WHERE "at" >= "mid"))::int AS "people",
      (COUNT(*) FILTER (WHERE "at" < "mid"))::int AS "before"
    FROM "done" CROSS JOIN "span" LEFT JOIN "User" ON "User"."id" = "who"
    WHERE "at" >= "from" AND "User"."isDemo" IS NOT TRUE
    GROUP BY "kind"`;
  return ACTIVITY_KINDS.map(({ kind, label }) => {
    const row = rows.find((r) => r.kind === kind);
    return { kind, label, count: row?.count ?? 0, people: row?.people ?? 0, before: row?.before ?? 0 };
  });
}

export async function usageStats(now: Date = new Date()) {
  const real = { team: { isDemo: false } };
  const [teams, members, visits, first, done] = await Promise.all([
    prisma.team.findMany({ where: { isDemo: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.teamMember.findMany({
      where: real,
      select: { userId: true, teamId: true, user: { select: { pushSubscriptions: { select: { id: true }, take: 1 } } } },
    }),
    prisma.visit.findMany({ where: { ...real, day: { gte: dayKey(now, 29) } }, select: { userId: true, teamId: true, day: true } }),
    prisma.visit.findFirst({ where: real, orderBy: { day: "asc" }, select: { day: true } }),
    activity(now),
  ]);
  const onTeams = members.map((m) => ({ userId: m.userId, teamId: m.teamId, push: m.user.pushSubscriptions.length > 0 }));
  return { ...countVisits(visits, onTeams, teams, now), since: first?.day ?? null, activity: done };
}

export type Usage = Awaited<ReturnType<typeof usageStats>>;
