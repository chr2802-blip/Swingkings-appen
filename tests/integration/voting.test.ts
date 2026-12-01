import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { castVote } from "@/lib/voting";
import { feedPosts } from "@/lib/feed";
import { vote } from "@/app/actions/social";
import { formData, makeMember, makePoll, makeSquad, makeTeam, signIn, signOut } from "../helpers/factories";
import { expectRedirectToLogin } from "../helpers/expect";

async function pollFor(anonymous: boolean, multipleChoice = false, texts = ["Fredag", "Lørdag"]) {
  const team = await makeTeam();
  const author = await makeMember(team.id, "Anna");
  const voter = await makeMember(team.id, "Bo");
  const { poll, optionIds } = await makePoll(team.id, author.id, { anonymous, multipleChoice, texts });
  return { team, author, voter, poll, optionIds, friday: optionIds[0]!, saturday: optionIds[1]! };
}

/** An anonymous poll's counts, in the order its answers were written. */
async function counts(pollId: string) {
  return (await prisma.pollOption.findMany({ where: { pollId }, orderBy: { position: "asc" } })).map((o) => o.anonymousVotes);
}

/** What Postgres itself keeps about each answer's row: the transaction that last wrote it. */
async function writers(pollId: string) {
  return prisma.$queryRaw<{ id: string; xmin: string }[]>`SELECT "id", xmin::text AS xmin FROM "PollOption" WHERE "pollId" = ${pollId}`;
}

describe("castVote", () => {
  it("keeps an anonymous vote as a count only, with no row naming or pointing at the choice", async () => {
    const { team, voter, poll, optionIds } = await pollFor(true, false, ["Fredag", "Lørdag", "Søndag"]);
    expect(await castVote(team.id, voter.id, poll.id, [optionIds[1]!])).toEqual({ ok: true, teamIds: [team.id] });

    expect(await prisma.pollVote.count()).toBe(0);
    expect(await counts(poll.id)).toEqual([0, 1, 0]);
    expect(await prisma.pollBallot.count({ where: { pollId: poll.id, userId: voter.id } })).toBe(1);
    // Every answer was rewritten by the ballot's own transaction — the chosen and the rest
    // alike — so nothing on disk tells the chosen one apart.
    const [ballot] = await prisma.$queryRaw<{ xmin: string }[]>`SELECT xmin::text AS xmin FROM "PollBallot" WHERE "pollId" = ${poll.id}`;
    const written = await writers(poll.id);
    expect(written).toHaveLength(3);
    expect(new Set(written.map((w) => w.xmin))).toEqual(new Set([ballot!.xmin]));
  });

  it("counts a multiple-choice anonymous ballot once per answer ticked, and refuses a second one", async () => {
    const { team, author, voter, poll, friday, saturday } = await pollFor(true, true);
    expect(await castVote(team.id, voter.id, poll.id, [friday, saturday])).toMatchObject({ ok: true });
    expect(await castVote(team.id, author.id, poll.id, [saturday])).toMatchObject({ ok: true });
    expect(await counts(poll.id)).toEqual([1, 2]);
    expect(await prisma.pollBallot.count({ where: { pollId: poll.id } })).toBe(2);

    // Nobody knows what was chosen, so it cannot be changed.
    expect(await castVote(team.id, voter.id, poll.id, [friday])).toEqual({
      ok: false,
      error: "Du har allerede stemt. En anonym stemme kan ikke ændres.",
    });
    expect(await counts(poll.id)).toEqual([1, 2]);
    expect(await prisma.pollVote.count()).toBe(0);
  });

  it("refuses two answers in a single-choice anonymous poll", async () => {
    const { team, voter, poll, friday, saturday } = await pollFor(true);
    expect(await castVote(team.id, voter.id, poll.id, [friday, saturday])).toEqual({ ok: false, error: "Du kan kun vælge ét svar." });
    expect(await counts(poll.id)).toEqual([0, 0]);
    expect(await prisma.pollBallot.count()).toBe(0);
  });

  it("takes one anonymous ballot however many presses arrive at once", async () => {
    const { team, voter, poll, friday } = await pollFor(true);
    const results = await Promise.all([1, 2, 3].map(() => castVote(team.id, voter.id, poll.id, [friday])));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    // The presses that failed on the ballot took their counts with them.
    expect(await counts(poll.id)).toEqual([1, 0]);
  });

  it("lets an open poll's vote be changed, keeping one ballot", async () => {
    const { team, voter, poll, friday, saturday } = await pollFor(false);
    await castVote(team.id, voter.id, poll.id, [friday]);
    await castVote(team.id, voter.id, poll.id, [saturday]);
    const votes = await prisma.pollVote.findMany({ where: { pollId: poll.id } });
    expect(votes.map((v) => [v.optionId, v.voterId])).toEqual([[saturday, voter.id]]);
    expect(await prisma.pollBallot.count({ where: { pollId: poll.id } })).toBe(1);
    // A poll with names on keeps no counts.
    expect(await counts(poll.id)).toEqual([0, 0]);
  });

  it("refuses a closed poll and another team's poll", async () => {
    for (const anonymous of [false, true]) {
      const { team, voter, poll, friday } = await pollFor(anonymous);
      const other = await makeTeam("Andet hold");
      expect(await castVote(other.id, voter.id, poll.id, [friday])).toEqual({ ok: false, error: "Afstemningen findes ikke." });
      await prisma.poll.update({ where: { id: poll.id }, data: { closedAt: new Date() } });
      expect(await castVote(team.id, voter.id, poll.id, [friday])).toEqual({ ok: false, error: "Afstemningen er lukket." });
      expect(await counts(poll.id)).toEqual([0, 0]);
    }
    expect(await prisma.pollVote.count()).toBe(0);
    expect(await prisma.pollBallot.count()).toBe(0);
  });
});

describe("vote (anonymous)", () => {
  it("shows the counts to a voter, nothing to somebody who has not voted while open, and everything once closed", async () => {
    const { team, anna, bo, admin } = await makeSquad();
    const { poll, optionIds } = await makePoll(team.id, anna.id, { anonymous: true });
    await signIn(bo);
    expect(await vote(undefined, formData({ pollId: poll.id, optionId: optionIds[1]! }))).toEqual({ ok: true });

    const seen = async (viewer: { id: string }, canAdminister = false) => (await feedPosts(team.id, { id: viewer.id, canAdminister }))[0]!.poll!;
    expect((await seen(bo)).options.map((o) => [o.id, o.votes, o.voters])).toEqual([
      [optionIds[1], 1, []],
      [optionIds[0], 0, []],
    ]);
    // Not voted, poll open: not even an admin is told.
    expect((await seen(admin, true)).options.every((o) => o.votes === 0 && o.share === 0 && !o.leading)).toBe(true);
    expect(await seen(admin, true)).toMatchObject({ ballots: 1, voters: [], myChoices: [] });

    await prisma.poll.update({ where: { id: poll.id }, data: { closedAt: new Date() } });
    expect((await seen(admin, true)).options[0]).toMatchObject({ id: optionIds[1], votes: 1, share: 1, leading: true, voters: [] });
  });

  it("keeps a hidden anonymous result from everybody until it is shown", async () => {
    const { team, anna, bo } = await makeSquad();
    const { poll, optionIds } = await makePoll(team.id, anna.id, { anonymous: true, hideResults: true });
    await signIn(bo);
    expect(await vote(undefined, formData({ pollId: poll.id, optionId: optionIds[0]! }))).toEqual({ ok: true });
    await prisma.poll.update({ where: { id: poll.id }, data: { closedAt: new Date() } });
    for (const viewer of [anna, bo]) {
      const [post] = await feedPosts(team.id, { id: viewer.id, canAdminister: true });
      expect(post!.poll!.options.every((o) => o.votes === 0)).toBe(true);
    }
    await prisma.poll.update({ where: { id: poll.id }, data: { resultsShownAt: new Date() } });
    const [post] = await feedPosts(team.id, { id: anna.id, canAdminister: false });
    expect(post!.poll!.options[0]).toMatchObject({ votes: 1, voters: [] });
  });

  it("does not find another team's poll, and sends somebody signed out to the login page", async () => {
    const { team, anna } = await makeSquad();
    const { poll, optionIds } = await makePoll(team.id, anna.id, { anonymous: true });
    const other = await makeSquad("Andet hold");
    await signIn(other.bo);
    expect(await vote(undefined, formData({ pollId: poll.id, optionId: optionIds[0]! }))).toEqual({ ok: false, error: "Afstemningen findes ikke." });
    expect(await counts(poll.id)).toEqual([0, 0]);

    signOut();
    await expectRedirectToLogin(() => vote(undefined, formData({ pollId: poll.id, optionId: optionIds[0]! })));
    expect(await counts(poll.id)).toEqual([0, 0]);
    expect(await prisma.pollBallot.count()).toBe(0);
  });
});
