import { prisma } from "./prisma";
import { pollsSeenBy } from "./club-reach";
import { checkVote } from "./polls";

/**
 * Casting (or, in an open poll, changing) a vote. The poll is found under the team's reach —
 * its own, or one on a club post shown to it — so another team's own poll is not found.
 * Says which teams the poll is shown to, to tell them.
 *
 * Anonymous: one transaction writes the ballot ("has voted") and raises the chosen answers'
 * counts (`PollOption.anonymousVotes`). It writes no vote row, and it updates *every* answer
 * of the poll in one statement — the chosen by one, the rest by nothing — so each answer's
 * row is rewritten alike, in the same transaction, and nothing on disk points at the choice.
 * The ballot's primary key is what stops a second vote: two presses at once and one of them
 * fails on it, taking its counts with it. Nobody knows the old choice, so an anonymous vote
 * cannot be changed (`checkVote`). Open: the voter's earlier votes are replaced.
 */
export async function castVote(
  teamId: string,
  userId: string,
  pollId: string,
  chosen: string[],
  now: Date = new Date(),
): Promise<{ ok: true; teamIds: string[] } | { ok: false; error: string }> {
  const poll = await prisma.poll.findFirst({
    where: { AND: [{ id: pollId }, pollsSeenBy(teamId)] },
    select: {
      id: true,
      teamId: true,
      post: { select: { teams: { select: { teamId: true } } } },
      anonymous: true,
      multipleChoice: true,
      closesAt: true,
      closedAt: true,
      options: { select: { id: true } },
      ballots: { where: { userId }, select: { userId: true } },
    },
  });
  if (!poll) return { ok: false, error: "Afstemningen findes ikke." };
  const check = checkVote({ ...poll, optionIds: poll.options.map((o) => o.id) }, chosen, poll.ballots.length > 0, now);
  if (!check.ok) return check;

  try {
    if (poll.anonymous) {
      await prisma.$transaction([
        prisma.pollBallot.create({ data: { pollId: poll.id, userId } }),
        prisma.$executeRaw`
          UPDATE "PollOption"
          SET "anonymousVotes" = "anonymousVotes" + CASE WHEN "id" = ANY(${check.optionIds}::text[]) THEN 1 ELSE 0 END
          WHERE "pollId" = ${poll.id}`,
      ]);
    } else {
      await prisma.$transaction([
        prisma.pollVote.deleteMany({ where: { pollId: poll.id, voterId: userId } }),
        prisma.pollVote.createMany({ data: check.optionIds.map((optionId) => ({ pollId: poll.id, optionId, voterId: userId })) }),
        prisma.pollBallot.upsert({
          where: { pollId_userId: { pollId: poll.id, userId } },
          update: {},
          create: { pollId: poll.id, userId },
        }),
      ]);
    }
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return { ok: false, error: "Du har allerede stemt." };
    throw error;
  }
  return { ok: true, teamIds: poll.teamId ? [poll.teamId] : poll.post.teams.map((t) => t.teamId) };
}
