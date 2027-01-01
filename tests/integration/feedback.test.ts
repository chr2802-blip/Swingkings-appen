import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { deleteFeedback, sendFeedback, setFeedbackHandled } from "@/app/actions/feedback";
import { deleteMyAccount } from "@/app/actions/profile";
import { allFeedback } from "@/lib/feedback";
import { TEST_PASSWORD, formData, joinTeam, makeSquad, makeTeam, makeUser, signIn, signOut } from "../helpers/factories";
import { headerStore } from "../helpers/next-mocks";
import { expectRedirect, expectRedirectToLogin } from "../helpers/expect";

const report = (fields: Record<string, string> = {}) =>
  formData({ kind: "BUG", message: "Giv bøde gør ingenting", path: "/boder?fane=historik", ...fields });

describe("sendFeedback", () => {
  it("keeps what happened, the error, the page, the browser and the team on screen", async () => {
    const { team, anna } = await makeSquad();
    headerStore.set("user-agent", "Mozilla/5.0 (iPhone)");
    await signIn(anna);
    expect(await sendFeedback(undefined, report({ errorText: "  TypeError: x is undefined\n  at give  " }))).toEqual({
      ok: true,
      note: "Tak! Det er sendt.",
    });
    expect(await prisma.feedback.findFirstOrThrow()).toMatchObject({
      kind: "BUG",
      message: "Giv bøde gør ingenting",
      errorText: "TypeError: x is undefined\n  at give",
      path: "/boder?fane=historik",
      userAgent: "Mozilla/5.0 (iPhone)",
      authorId: anna.id,
      teamId: team.id,
      handledAt: null,
    });
  });

  it("takes feedback from somebody on no team, with no error and no browser", async () => {
    const loner = await makeUser({ name: "Ene" });
    await signIn(loner);
    expect(await sendFeedback(undefined, formData({ kind: "IDEA", message: "Mørk tilstand?", path: "/profil" }))).toMatchObject({ ok: true });
    expect(await prisma.feedback.findFirstOrThrow()).toMatchObject({ kind: "IDEA", errorText: null, userAgent: null, teamId: null });
  });

  it("keeps only a path inside the app, and cuts a long error rather than refusing it", async () => {
    const { anna } = await makeSquad();
    await signIn(anna);
    await sendFeedback(undefined, report({ path: "https://evil.example/x", errorText: "e".repeat(20_000) }));
    await sendFeedback(undefined, report({ path: "//evil.example" }));
    const [second, first] = await prisma.feedback.findMany({ orderBy: { createdAt: "desc" } });
    expect(first!.path).toBe("/");
    expect(first!.errorText).toHaveLength(8_000);
    expect(second!.path).toBe("/");
  });

  it("refuses no message, an unknown kind, a message too long and an anonymous caller", async () => {
    const { anna } = await makeSquad();
    await signIn(anna);
    expect(await sendFeedback(undefined, report({ message: "   " }))).toEqual({ ok: false, error: "Skriv, hvad der skete." });
    expect(await sendFeedback(undefined, report({ kind: "PRAISE" }))).toEqual({ ok: false, error: "Vælg, om det er en fejl eller feedback." });
    expect(await sendFeedback(undefined, report({ message: "x".repeat(4_001) }))).toMatchObject({ ok: false });
    signOut();
    await expectRedirectToLogin(() => sendFeedback(undefined, report()));
    expect(await prisma.feedback.count()).toBe(0);
  });

  it("is limited, so a loop cannot fill the list", async () => {
    const { anna } = await makeSquad();
    await signIn(anna);
    for (let i = 0; i < 8; i++) expect(await sendFeedback(undefined, report())).toMatchObject({ ok: true });
    expect(await sendFeedback(undefined, report())).toMatchObject({ ok: false, error: expect.stringContaining("Prøv igen om") });
    expect(await prisma.feedback.count()).toBe(8);
  });

  it("tells the super admin on the first team they are on, linked to the feedback", async () => {
    const { team, anna } = await makeSquad();
    const other = await makeTeam("Andet hold");
    const boss = await makeUser({ name: "Boss", role: "SUPER_ADMIN" });
    await joinTeam(boss.id, other.id);
    await joinTeam(boss.id, team.id);
    // Joined a day apart: two rows made in the same millisecond would tie.
    await prisma.teamMember.update({
      where: { userId_teamId: { userId: boss.id, teamId: other.id } },
      data: { createdAt: new Date(Date.now() - 86_400_000) },
    });
    await signIn(anna);
    await sendFeedback(undefined, report());
    const feedback = await prisma.feedback.findFirstOrThrow();
    const notices = await prisma.notification.findMany();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      userId: boss.id,
      teamId: other.id,
      category: "TEAM",
      title: "Fejl fra Anna",
      body: "Giv bøde gør ingenting",
      url: "/admin/feedback",
      feedbackId: feedback.id,
    });

    // Deleting the feedback deletes the notice.
    await signIn(boss);
    await deleteFeedback(undefined, formData({ id: feedback.id }));
    expect(await prisma.notification.count()).toBe(0);
  });

  it("writes no notice for a super admin on no team, nor for the super admin's own feedback", async () => {
    const { anna } = await makeSquad();
    const boss = await makeUser({ name: "Boss", role: "SUPER_ADMIN" });
    await signIn(anna);
    await sendFeedback(undefined, report());
    expect(await prisma.notification.count()).toBe(0);

    const { team } = await makeSquad("Andet hold");
    await joinTeam(boss.id, team.id);
    await signIn(boss);
    await sendFeedback(undefined, report());
    expect(await prisma.notification.count()).toBe(0);
    // A super admin looking into a team keeps it on the feedback only when they are on it.
    expect((await prisma.feedback.findMany()).map((f) => f.authorId)).toEqual(expect.arrayContaining([anna.id, boss.id]));
  });
});

describe("the super admin's list", () => {
  it("shows the unhandled first, newest first, and marks them handled and open again", async () => {
    const { anna, bo } = await makeSquad();
    const boss = await makeUser({ name: "Boss", role: "SUPER_ADMIN" });
    await signIn(anna);
    await sendFeedback(undefined, report({ message: "Først" }));
    await signIn(bo);
    await sendFeedback(undefined, report({ message: "Sidst", kind: "IDEA" }));
    const first = await prisma.feedback.findFirstOrThrow({ where: { message: "Først" } });

    await signIn(boss);
    expect((await allFeedback()).map((f) => f.message)).toEqual(["Sidst", "Først"]);
    expect(await setFeedbackHandled(undefined, formData({ id: (await prisma.feedback.findFirstOrThrow({ where: { message: "Sidst" } })).id, handled: "true" }))).toEqual({
      ok: true,
      note: "Markeret som klaret.",
    });
    const listed = await allFeedback();
    expect(listed.map((f) => f.message)).toEqual(["Først", "Sidst"]);
    expect(listed[0]).toMatchObject({ author: { name: "Anna" }, team: { name: "Swingkings" } });
    expect(await prisma.feedback.count({ where: { handledAt: null } })).toBe(1);

    expect(await setFeedbackHandled(undefined, formData({ id: listed[1]!.id, handled: "false" }))).toEqual({ ok: true, note: "Åbnet igen." });
    expect(await prisma.feedback.count({ where: { handledAt: null } })).toBe(2);
    expect(await setFeedbackHandled(undefined, formData({ id: "nope", handled: "true" }))).toEqual({ ok: false, error: "Den findes ikke længere." });

    await deleteFeedback(undefined, formData({ id: first.id }));
    expect(await prisma.feedback.count()).toBe(1);
  });

  it("is the super admin's alone: a team's admin is sent away and changes nothing", async () => {
    const { admin, anna } = await makeSquad();
    await signIn(anna);
    await sendFeedback(undefined, report());
    const feedback = await prisma.feedback.findFirstOrThrow();
    for (const who of [admin, anna]) {
      await signIn(who);
      await expectRedirect(() => setFeedbackHandled(undefined, formData({ id: feedback.id, handled: "true" })), "/oversigt");
      await expectRedirect(() => deleteFeedback(undefined, formData({ id: feedback.id })), "/oversigt");
    }
    expect(await prisma.feedback.findFirstOrThrow()).toMatchObject({ handledAt: null });
  });

  it("loses a person's feedback with their account", async () => {
    const { anna } = await makeSquad();
    await signIn(anna);
    await sendFeedback(undefined, report());
    await expectRedirect(() => deleteMyAccount(undefined, formData({ password: TEST_PASSWORD })), "/login?slettet=1");
    expect(await prisma.feedback.count()).toBe(0);
  });
});
