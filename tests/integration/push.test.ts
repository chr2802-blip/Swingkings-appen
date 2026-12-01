import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";

// The push services are stood in for: every send is recorded, and an endpoint can be
// told to answer like one that has gone away.
const push = vi.hoisted(() => ({ sent: [] as { endpoint: string; payload: string; options: unknown }[], gone: new Set<string>(), broken: new Set<string>() }));
vi.mock("web-push", () => ({
  setVapidDetails: vi.fn(),
  sendNotification: async (sub: { endpoint: string }, payload: string, options: unknown) => {
    if (push.gone.has(sub.endpoint)) throw Object.assign(new Error("Gone"), { statusCode: 410 });
    if (push.broken.has(sub.endpoint)) throw Object.assign(new Error("Boom"), { statusCode: 500 });
    push.sent.push({ endpoint: sub.endpoint, payload, options });
  },
}));

const feed = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/safe-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/safe-fetch")>()),
  safeFetch: async () => {
    feed.calls++;
    return new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR");
  },
}));

import { PUSH_TIMEOUT_MS, sendPushToUsers } from "@/lib/push";
import { notify } from "@/lib/notifications";
import { removeSubscription, saveSubscription, sendTestPush } from "@/app/actions/push";
import { GET as dailyJob } from "@/app/api/cron/daily/route";
import { joinTeam, makeSquad, makeUser, signIn } from "../helpers/factories";
import { afterQueue, runAfter } from "../helpers/next-mocks";
import { expectRedirectToLogin } from "../helpers/expect";

const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) };
// A push service's address: only those are saved and sent to.
const endpoint = (n: number) => `https://fcm.googleapis.com/fcm/send/${n}`;

function subscribe(userId: string, n: number) {
  return prisma.pushSubscription.create({ data: { userId, endpoint: endpoint(n), ...keys } });
}

beforeEach(() => {
  push.sent.length = 0;
  push.gone.clear();
  push.broken.clear();
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "test-public";
  process.env.VAPID_PRIVATE_KEY = "test-private";
});

describe("saveSubscription", () => {
  it("saves a browser's subscription, and moves it to whoever signs in on that device", async () => {
    const anna = await makeUser({ name: "Anna" });
    const bo = await makeUser({ name: "Bo" });
    await signIn(anna);
    expect(await saveSubscription({ endpoint: endpoint(1), keys })).toBe(true);
    await signIn(bo);
    expect(await saveSubscription({ endpoint: endpoint(1), keys })).toBe(true);
    expect(await prisma.pushSubscription.findMany({ select: { userId: true } })).toEqual([{ userId: bo.id }]);
  });

  it("keeps ten devices per person: past that the oldest make room", async () => {
    const anna = await makeUser({ name: "Anna" });
    await signIn(anna);
    for (let n = 1; n <= 12; n++) {
      expect(await saveSubscription({ endpoint: endpoint(n), keys })).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const kept = (await prisma.pushSubscription.findMany({ select: { endpoint: true } })).map((row) => row.endpoint).sort();
    expect(kept).toEqual(Array.from({ length: 10 }, (_, i) => endpoint(i + 3)).sort());
    // Saving a device already held takes no second place.
    expect(await saveSubscription({ endpoint: endpoint(5), keys })).toBe(true);
    expect(await prisma.pushSubscription.count()).toBe(10);
  });

  it("refuses an endpoint that is not a known push service, and keys a browser would not send", async () => {
    await signIn(await makeUser());
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/1",
      "https://8.8.8.8/push",
      "https://example.com/push",
      "https://fcm.googleapis.com.example.com/push",
      "https://evilpush.apple.com/push",
      "https://fcm.googleapis.com:8443/fcm/send/1",
      "https://user@fcm.googleapis.com/fcm/send/1",
      "https://127.0.0.1/push",
      "https://localhost/push",
      "ikke-en-url",
    ]) {
      expect(await saveSubscription({ endpoint: bad, keys }), bad).toBe(false);
    }
    for (const good of [
      "https://web.push.apple.com/QAbc",
      "https://api.push.apple.com/x",
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://wns2-db5p.notify.windows.com/w/?token=x",
    ]) {
      expect(await saveSubscription({ endpoint: good, keys }), good).toBe(true);
    }
    await prisma.pushSubscription.deleteMany();
    expect(await saveSubscription({ endpoint: endpoint(1), keys: { p256dh: "kort", auth: keys.auth } })).toBe(false);
    expect(await saveSubscription({ endpoint: endpoint(1), keys: { p256dh: keys.p256dh, auth: "<script>" } })).toBe(false);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it("removes only the caller's own subscription", async () => {
    const anna = await makeUser({ name: "Anna" });
    const bo = await makeUser({ name: "Bo" });
    await subscribe(anna.id, 1);
    await signIn(bo);
    await removeSubscription(endpoint(1));
    expect(await prisma.pushSubscription.count()).toBe(1);
    await signIn(anna);
    await removeSubscription(endpoint(1));
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it("needs a session", async () => {
    await expectRedirectToLogin(() => saveSubscription({ endpoint: endpoint(1), keys }));
  });
});

describe("sendPushToUsers", () => {
  it("sends to every device, with a timeout, and forgets the ones that have gone", async () => {
    const anna = await makeUser();
    await subscribe(anna.id, 1);
    await subscribe(anna.id, 2);
    await subscribe(anna.id, 3);
    push.gone.add(endpoint(2));
    push.broken.add(endpoint(3));

    expect(await sendPushToUsers([anna.id], { title: "Hej", body: "Test" })).toBe(1);
    expect(push.sent).toEqual([{ endpoint: endpoint(1), payload: JSON.stringify({ title: "Hej", body: "Test" }), options: { timeout: PUSH_TIMEOUT_MS } }]);
    // 410 means the subscription is dead; a 500 is the service's bad day, so it is kept.
    expect((await prisma.pushSubscription.findMany({ select: { endpoint: true } })).map((s) => s.endpoint).sort()).toEqual([endpoint(1), endpoint(3)]);
  });

  it("sends nothing to nobody", async () => {
    expect(await sendPushToUsers([], { title: "x", body: "x" })).toBe(0);
  });

  it("never sends to an endpoint that is not a known push service, and forgets it", async () => {
    const anna = await makeUser();
    await subscribe(anna.id, 1);
    // Saved before the push services were the only ones allowed.
    await prisma.pushSubscription.create({ data: { userId: anna.id, endpoint: "https://10.0.0.5/push", ...keys } });
    expect(await sendPushToUsers([anna.id], { title: "Hej", body: "Test" })).toBe(1);
    expect(push.sent.map((s) => s.endpoint)).toEqual([endpoint(1)]);
    expect((await prisma.pushSubscription.findMany({ select: { endpoint: true } })).map((s) => s.endpoint)).toEqual([endpoint(1)]);
  });

  it("sends a test notification to the caller, a few times a quarter of an hour", async () => {
    const anna = await makeUser();
    await subscribe(anna.id, 1);
    await signIn(anna);
    for (let i = 0; i < 5; i++) expect(await sendTestPush()).toBe(1);
    expect(await sendTestPush()).toBeNull();
    expect(push.sent).toHaveLength(5);
    // Counted per person: somebody else may still test theirs.
    const bo = await makeUser({ name: "Bo" });
    await subscribe(bo.id, 2);
    await signIn(bo);
    expect(await sendTestPush()).toBe(1);
  });

  it("sends no test without a session", async () => {
    await expectRedirectToLogin(() => sendTestPush());
  });
});

describe("notify", () => {
  it("tells everybody but the person who caused it, once each, after the response", async () => {
    const { team, anna, bo, admin } = await makeSquad();
    await subscribe(anna.id, 1);
    await subscribe(bo.id, 2);
    await subscribe(admin.id, 3);

    await notify(team.id, [anna.id, bo.id, bo.id, admin.id], admin.id, { category: "FINES", title: "Bøde", body: "x", url: "/boder" });
    expect(push.sent).toHaveLength(0);
    await runAfter();
    expect(push.sent.map((s) => s.endpoint).sort()).toEqual([endpoint(1), endpoint(2)]);
  });

  it("pushes nothing when only the actor would hear, or with no keys", async () => {
    const { team, anna } = await makeSquad();
    await notify(team.id, [anna.id], anna.id, { category: "FINES", title: "x", body: "x", url: "/" });
    delete process.env.VAPID_PRIVATE_KEY;
    await notify(team.id, ["someone"], anna.id, { category: "FINES", title: "x", body: "x", url: "/" });
    expect(afterQueue).toHaveLength(0);
  });
});

describe("the daily job", () => {
  const call = (auth?: string) =>
    dailyJob(new Request("http://localhost/api/cron/daily", { headers: auth ? { authorization: auth } : {} }));

  it("answers nobody without the cron secret", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer forkert")).status).toBe(401);
  });

  it("syncs every team with a link and reminds assignees of jobs due by tomorrow, once a day", async () => {
    const { team, anna, bo } = await makeSquad();
    await prisma.team.update({ where: { id: team.id }, data: { calendarUrl: "https://kampklar.dk/a.ics" } });
    await makeSquad("Uden link");
    await subscribe(anna.id, 1);
    await subscribe(bo.id, 2);
    const hours = (h: number) => new Date(Date.now() + h * 3_600_000);
    const due = await prisma.task.create({ data: { teamId: team.id, title: "Tøjvask", dueAt: hours(5), assignees: { create: { userId: anna.id } } } });
    await prisma.task.create({ data: { teamId: team.id, title: "Om en uge", dueAt: hours(24 * 7), assignees: { create: { userId: bo.id } } } });
    await prisma.task.create({ data: { teamId: team.id, title: "Færdig", dueAt: hours(5), doneAt: new Date(), assignees: { create: { userId: bo.id } } } });
    await prisma.task.create({ data: { teamId: team.id, title: "Ingen", dueAt: hours(5) } });
    // A job on an activity that is over is done, though nobody ticked it off: no more reminders.
    const played = await prisma.match.create({ data: { teamId: team.id, title: "Kamp", kind: "MATCH", startsAt: hours(-48) } });
    await prisma.task.create({ data: { teamId: team.id, matchId: played.id, title: "Overstået", dueAt: hours(-48), assignees: { create: { userId: bo.id } } } });

    const response = await call("Bearer test-cron-secret");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ tasksDue: 1, notificationsSent: 1, synced: { [team.id]: "+0 ~0 x0" } });
    expect(feed.calls).toBe(1);
    expect(JSON.parse(push.sent[0]!.payload)).toMatchObject({ title: "Husk: Tøjvask", url: `/opgaver/${due.id}` });

    // A second run the same day reminds nobody again.
    expect(await (await call("Bearer test-cron-secret")).json()).toMatchObject({ tasksDue: 0 });
  });

  it("reminds a person of each of their jobs, on every team, with one look-up of the devices for them all", async () => {
    const { team, anna, bo } = await makeSquad();
    const other = await makeSquad("Andet hold");
    await joinTeam(anna.id, other.team.id);
    await subscribe(anna.id, 1);
    await subscribe(bo.id, 2);
    const soon = new Date(Date.now() + 5 * 3_600_000);
    const job = (teamId: string, title: string, userIds: string[]) =>
      prisma.task.create({ data: { teamId, title, dueAt: soon, assignees: { create: userIds.map((userId) => ({ userId })) } } });
    const wash = await job(team.id, "Tøjvask", [anna.id, bo.id]);
    const balls = await job(team.id, "Bolde", [anna.id]);
    const there = await job(other.team.id, "Kørsel", [anna.id]);

    const lookups = vi.spyOn(prisma.pushSubscription, "findMany");
    const body = await (await call("Bearer test-cron-secret")).json();
    expect(body).toMatchObject({ tasksDue: 3, notificationsSent: 4 });
    expect(lookups).toHaveBeenCalledTimes(1);
    lookups.mockRestore();

    const rows = await prisma.notification.findMany({ select: { teamId: true, userId: true, taskId: true } });
    expect(rows.map((r) => `${r.userId === anna.id ? "anna" : "bo"}:${r.taskId}:${r.teamId === team.id ? "1" : "2"}`).sort()).toEqual(
      [`anna:${wash.id}:1`, `anna:${balls.id}:1`, `anna:${there.id}:2`, `bo:${wash.id}:1`].sort(),
    );
    // Each push names its own job, and opens its own notification.
    const payloads = push.sent.map((s) => JSON.parse(s.payload) as { title: string; tag: string; notificationId: string });
    expect(payloads.map((p) => p.tag).sort()).toEqual([`task-${balls.id}`, `task-${there.id}`, `task-${wash.id}`, `task-${wash.id}`].sort());
    const ids = new Set((await prisma.notification.findMany({ select: { id: true } })).map((n) => n.id));
    expect(payloads.every((p) => ids.has(p.notificationId))).toBe(true);
    const annas = await prisma.notification.findMany({ where: { userId: anna.id }, select: { id: true, taskId: true } });
    for (const p of payloads.filter((p) => annas.some((n) => n.id === p.notificationId))) {
      expect(p.tag).toBe(`task-${annas.find((n) => n.id === p.notificationId)!.taskId}`);
    }
  });

  it("opens a reminded job on an activity in its sheet, over the activity's jobs", async () => {
    const { team, anna } = await makeSquad();
    await subscribe(anna.id, 1);
    const match = await prisma.match.create({ data: { teamId: team.id, title: "Grill", kind: "OTHER", startsAt: new Date(Date.now() + 5 * 3_600_000) } });
    const due = await prisma.task.create({
      data: { teamId: team.id, matchId: match.id, title: "Kul", dueAt: match.startsAt, assignees: { create: { userId: anna.id } } },
    });
    await call("Bearer test-cron-secret");
    expect(JSON.parse(push.sent[0]!.payload)).toMatchObject({ url: `/aktiviteter/${match.id}/opgaver?opgave=${due.id}` });
  });
});
