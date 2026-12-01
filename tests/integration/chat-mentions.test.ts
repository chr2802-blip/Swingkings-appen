import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { sendChatMessage } from "@/app/actions/social";
import { formData, makeSquad, signIn } from "../helpers/factories";
import { runAfter } from "../helpers/next-mocks";

// The push services are stood in for: who would get which notification is recorded.
const sent = vi.hoisted(() => [] as { to: string[]; title: string }[]);
vi.mock("@/lib/push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/push")>()),
  sendPushToUsers: async (to: string[], payload: { title: string }) => void sent.push({ to: [...to].sort(), title: payload.title }),
  sendPushes: async (messages: { userId: string; payload: { title: string } }[]) => {
    for (const { userId, payload } of messages) sent.push({ to: [userId], title: payload.title });
  },
}));

beforeEach(() => {
  sent.length = 0;
  process.env.VAPID_PRIVATE_KEY = "test";
});
afterEach(() => {
  delete process.env.VAPID_PRIVATE_KEY;
});

const told = async (userId: string) =>
  (await prisma.notification.findMany({ where: { userId }, select: { category: true, title: true, url: true } })).map(
    (n) => `${n.category}: ${n.title} → ${n.url}`,
  );

describe("tagging in the chat", () => {
  it("tells the tagged, even one who turned the chat off — and nobody else is told by it", async () => {
    const { team, anna, bo, treasurer } = await makeSquad();
    await prisma.teamMember.update({ where: { userId_teamId: { userId: anna.id, teamId: team.id } }, data: { mutedPush: ["CHAT"] } });
    await signIn(bo);
    expect(await sendChatMessage(undefined, formData({ body: "@Anna har du bolde med?" }))).toEqual({ ok: true });
    await runAfter();
    expect(sent).toContainEqual({ to: [anna.id], title: "Bo nævnte dig i chatten" });
    expect(await told(anna.id)).toEqual(["MENTIONS: Bo nævnte dig i chatten → /chat"]);
    expect(await told(treasurer.id)).toEqual([]);
  });

  it("tells the whole team with @alle, but never the writer", async () => {
    const { anna, bo, treasurer, admin } = await makeSquad();
    await signIn(bo);
    expect(await sendChatMessage(undefined, formData({ body: "@alle træning er flyttet" }))).toEqual({ ok: true });
    for (const who of [anna, treasurer, admin]) expect(await told(who.id)).toEqual(["MENTIONS: Bo nævnte dig i chatten → /chat"]);
    expect(await told(bo.id)).toEqual([]);
  });

  it("cannot tag somebody on another team, and a message with no tag tells nobody", async () => {
    const { bo, anna } = await makeSquad();
    const other = await makeSquad("Andre");
    await prisma.user.update({ where: { id: other.anna.id }, data: { name: "Fremmed" } });
    await signIn(bo);
    expect(await sendChatMessage(undefined, formData({ body: "Hej @Fremmed og Anna" }))).toEqual({ ok: true });
    expect(await told(other.anna.id)).toEqual([]);
    expect(await told(anna.id)).toEqual([]);
  });
});
