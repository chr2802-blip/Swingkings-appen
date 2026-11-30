import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createPost, editPost } from "@/app/actions/social";
import { formData, makeSquad, signIn } from "../helpers/factories";

/** What each person was told, by title. */
const told = async (userId: string) =>
  (await prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { category: true, title: true } })).map(
    (n) => `${n.category}: ${n.title}`,
  );

describe("tagging in a post", () => {
  it("tells the tagged that they were tagged, and everybody else of a new post — each once", async () => {
    const { anna, bo, treasurer, admin } = await makeSquad();
    await signIn(bo);
    expect(await createPost(undefined, formData({ body: "Flot mål af @Anna og @Anna i dag, @Bo" }))).toEqual({ ok: true });
    expect(await told(anna.id)).toEqual(["MENTIONS: Bo nævnte dig i et opslag"]);
    expect(await told(treasurer.id)).toEqual(["FEED: Bo delte i feedet"]);
    expect(await told(admin.id)).toEqual(["FEED: Bo delte i feedet"]);
    // Tagging oneself tells nobody.
    expect(await told(bo.id)).toEqual([]);
  });

  it("tags a poll's teammates too, and the rest hear of the poll", async () => {
    const { anna, treasurer, bo } = await makeSquad();
    await signIn(bo);
    expect(await createPost(undefined, formData({ body: "@Kasserer skal vi grille?", withPoll: "on", pollOption: ["Ja", "Nej"] }))).toEqual({ ok: true });
    expect(await told(treasurer.id)).toEqual(["MENTIONS: Bo nævnte dig i et opslag"]);
    expect(await told(anna.id)).toEqual(["FEED: Bo har lavet en afstemning 🗳️"]);
    const poll = await prisma.poll.findFirstOrThrow({ include: { post: true } });
    // What is voted on is the post's words; the poll keeps no question of its own.
    expect(poll.question).toBeNull();
    expect(poll.post.body).toBe("@Kasserer skal vi grille?");
  });

  it("tags the whole team with @alle, who all hear it as being tagged", async () => {
    const { anna, bo, treasurer, admin } = await makeSquad();
    await signIn(bo);
    expect(await createPost(undefined, formData({ body: "@alle husk festen lørdag" }))).toEqual({ ok: true });
    for (const who of [anna, treasurer, admin]) expect(await told(who.id)).toEqual(["MENTIONS: Bo nævnte dig i et opslag"]);
    expect(await told(bo.id)).toEqual([]);
  });

  it("cannot tag somebody on another team", async () => {
    const { bo } = await makeSquad();
    const other = await makeSquad("Andre");
    await prisma.user.update({ where: { id: other.anna.id }, data: { name: "Fremmed" } });
    await signIn(bo);
    expect(await createPost(undefined, formData({ body: "Hej @Fremmed" }))).toEqual({ ok: true });
    expect(await told(other.anna.id)).toEqual([]);
  });

  it("on an edit, tells only those tagged now who were not before", async () => {
    const { team, anna, bo, treasurer, admin } = await makeSquad();
    const post = await prisma.post.create({ data: { teamId: team.id, authorId: bo.id, body: "Tak @Anna" } });
    await signIn(bo);
    expect(await editPost(undefined, formData({ id: post.id, body: "Tak @Anna og @Kasserer" }))).toEqual({ ok: true });
    expect(await told(anna.id)).toEqual([]);
    expect(await told(treasurer.id)).toEqual(["MENTIONS: Bo nævnte dig i et opslag"]);
    // An admin edits the post: the one tagged hears it from the admin.
    await signIn(admin);
    expect(await editPost(undefined, formData({ id: post.id, body: "Tak @Anna og @Kasserer og @Bo" }))).toEqual({ ok: true });
    expect(await told(bo.id)).toEqual(["MENTIONS: Træner nævnte dig i et opslag"]);
    expect(await told(treasurer.id)).toHaveLength(1);
  });

  it("an edit by somebody who may not change the post tags nobody", async () => {
    const { team, anna, bo, treasurer } = await makeSquad();
    const post = await prisma.post.create({ data: { teamId: team.id, authorId: bo.id, body: "Hej" } });
    await signIn(anna);
    expect(await editPost(undefined, formData({ id: post.id, body: "Hej @Kasserer" }))).toEqual({ ok: false, error: "Det er ikke dit opslag." });
    const other = await makeSquad("Andre");
    await signIn(other.admin);
    expect(await editPost(undefined, formData({ id: post.id, body: "Hej @Kasserer" }))).toEqual({ ok: false, error: "Opslaget findes ikke." });
    expect(await told(treasurer.id)).toEqual([]);
  });
});
