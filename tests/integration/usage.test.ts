import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { POST as visit } from "@/app/api/visit/route";
import { GET as dailyJob } from "@/app/api/cron/daily/route";
import { deletePlayer } from "@/app/actions/teams";
import { CHART_DAYS, KEEP_VISIT_DAYS, dayKey, recordVisit, usageStats } from "@/lib/usage";
import { formData, joinTeam, makeSquad, makeTeam, makeUser, signIn } from "../helpers/factories";

const NOW = new Date("2027-03-10T12:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);

describe("POST /api/visit", () => {
  it("notes the day once, on the team on screen", async () => {
    const { team, anna } = await makeSquad();
    await joinTeam(anna.id, (await makeTeam("Oldboys")).id);
    await signIn(anna);
    expect((await visit()).status).toBe(200);
    expect((await visit()).status).toBe(200);
    expect(await prisma.visit.findMany()).toEqual([{ userId: anna.id, teamId: team.id, day: dayKey(new Date()) }]);
  });

  it("refuses the signed-out and the teamless", async () => {
    expect((await visit()).status).toBe(401);
    await signIn(await makeUser());
    expect((await visit()).status).toBe(401);
    expect(await prisma.visit.count()).toBe(0);
  });

  it("does not count the super admin looking into a team they are not on", async () => {
    const { team } = await makeSquad();
    const root = await makeUser({ role: "SUPER_ADMIN" });
    await prisma.user.update({ where: { id: root.id }, data: { activeTeamId: team.id } });
    await signIn(root);
    expect((await visit()).status).toBe(200);
    expect(await prisma.visit.count()).toBe(0);
  });
});

describe("usageStats", () => {
  it("counts people once each, in all and per team, and those with push", async () => {
    const { team, anna, bo, admin } = await makeSquad();
    const other = await makeTeam("Oldboys");
    await joinTeam(anna.id, other.id);
    await recordVisit(team.id, anna.id, NOW);
    await recordVisit(other.id, anna.id, NOW);
    await recordVisit(team.id, bo.id, daysAgo(6));
    await recordVisit(team.id, admin.id, daysAgo(7));
    await prisma.pushSubscription.createMany({
      data: ["a", "b"].map((endpoint) => ({ userId: anna.id, endpoint, p256dh: "x", auth: "x" })),
    });

    const usage = await usageStats(NOW);
    expect(usage).toMatchObject({ people: 4, push: 1, today: 1, week: 2, month: 3, since: "2027-03-03" });
    expect(usage.days).toHaveLength(CHART_DAYS);
    expect(usage.days.at(-1)).toEqual({ day: "2027-03-10", active: 1 });
    expect(usage.teams).toEqual([
      { id: other.id, name: "Oldboys", members: 1, push: 1, week: 1, month: 1 },
      { id: team.id, name: "Swingkings", members: 4, push: 1, week: 2, month: 3 },
    ]);
  });

  it("counts what was done this week, by how many, against the week before", async () => {
    const { team, anna, bo } = await makeSquad();
    const said = (authorId: string, createdAt: Date) => ({ teamId: team.id, authorId, body: "Hej", createdAt });
    await prisma.chatMessage.createMany({
      data: [said(anna.id, NOW), said(anna.id, daysAgo(1)), said(bo.id, daysAgo(6.9)), said(bo.id, daysAgo(7.1)), said(bo.id, daysAgo(14.1))],
    });
    const challenge = await prisma.challenge.create({
      data: { teamId: team.id, description: "Bordtennis", units: 1, reportedById: anna.id, winnerId: anna.id, loserId: bo.id, createdAt: NOW },
    });
    const fine = { teamId: team.id, playerId: bo.id, reason: "For sent", units: 1, unitPriceKr: 10, createdAt: NOW };
    // Given by somebody since deleted, and one a challenge made.
    await prisma.fine.createMany({ data: [{ ...fine, issuedById: null }, { ...fine, issuedById: anna.id, challengeId: challenge.id }] });

    const { activity } = await usageStats(NOW);
    const of = (kind: string) => activity.find((a) => a.kind === kind);
    expect(of("chat")).toMatchObject({ count: 3, people: 2, before: 1 });
    expect(of("fine")).toMatchObject({ count: 1, people: 0, before: 0 });
    expect(of("challenge")).toMatchObject({ count: 1, people: 1 });
    expect(of("post")).toMatchObject({ count: 0, people: 0, before: 0 });
  });

  it("leaves the demo team out of every number, and names nobody", async () => {
    const { team, anna } = await makeSquad("Test");
    await prisma.team.update({ where: { id: team.id }, data: { isDemo: true } });
    await prisma.user.update({ where: { id: anna.id }, data: { isDemo: true } });
    await prisma.chatMessage.create({ data: { teamId: team.id, authorId: anna.id, body: "Hej", createdAt: NOW } });
    await recordVisit(team.id, anna.id, NOW);
    const usage = await usageStats(NOW);
    expect(usage).toMatchObject({ people: 0, today: 0, month: 0, since: null, teams: [] });
    expect(usage.activity.every((a) => a.count === 0)).toBe(true);
    expect(JSON.stringify(usage)).not.toContain(anna.id);
  });
});

it("a deleted player's visits go, and the daily job forgets those past KEEP_VISIT_DAYS", async () => {
  const { team, admin, anna, bo } = await makeSquad();
  const now = new Date();
  await recordVisit(team.id, anna.id, now);
  await recordVisit(team.id, bo.id, now);
  await recordVisit(team.id, bo.id, new Date(now.getTime() - (KEEP_VISIT_DAYS + 2) * 24 * 60 * 60 * 1000));
  await signIn(admin);
  expect(await deletePlayer(undefined, formData({ userId: anna.id }))).toEqual({ ok: true });
  await dailyJob(new Request("http://localhost/api/cron/daily", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
  expect(await prisma.visit.findMany()).toEqual([{ userId: bo.id, teamId: team.id, day: dayKey(now) }]);
});
