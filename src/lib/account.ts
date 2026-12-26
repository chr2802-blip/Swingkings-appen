import { randomBytes, randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { hashPassword } from "./auth";
import { discardPhotos } from "./photos";
import { fineAmount, kr } from "./money";
import { pruneClubAdmins } from "./clubs";
import { openTask } from "./tasks";

/**
 * Someone's own account, across every team they are on: a temporary password an admin
 * hands out, and deleting the account for good. Both cross teams on purpose — an account
 * is not one team's — so they read through `prisma`, not `teamDb`.
 */

/** No 0/O, 1/l/I: read aloud or off a phone, nobody has to guess which it was. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const TEMPORARY_PASSWORD_LENGTH = 10;

/** A password an admin gives a member who has forgotten theirs. Used once, then replaced. */
export function generateTemporaryPassword(): string {
  let password = "";
  for (let i = 0; i < TEMPORARY_PASSWORD_LENGTH; i++) password += ALPHABET[randomInt(ALPHABET.length)];
  return password;
}

/**
 * The name of a team this person is the only admin of while others are on it, or null:
 * without them it would have nobody to run it. Every team they are on is asked.
 */
export async function soleAdminOf(userId: string): Promise<string | null> {
  const memberships = await prisma.teamMember.findMany({
    where: { userId, role: "ADMIN" },
    select: { teamId: true, team: { select: { name: true } } },
  });
  for (const m of memberships) {
    const [admins, members] = await Promise.all([
      prisma.teamMember.count({ where: { teamId: m.teamId, role: "ADMIN" } }),
      prisma.teamMember.count({ where: { teamId: m.teamId } }),
    ]);
    if (admins === 1 && members > 1) return m.team.name;
  }
  return null;
}

/**
 * Why somebody may not (yet) delete their account, or null when they may:
 * - the super admin looks after the whole installation, and there is only ever one;
 * - the last admin of a team others are on would leave it with nobody to run it;
 * - fines owed and not marked paid would vanish from the box with the account.
 *   Fines from a team they have left still count: leaving does not pay them.
 */
export async function deletionBlocker(userId: string): Promise<string | null> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      role: true,
      memberships: { select: { teamId: true, finesPaidAt: true } },
    },
  });
  if (user.role === "SUPER_ADMIN") return "Super admin kan ikke slette sin konto.";

  const sole = await soleAdminOf(userId);
  if (sole) return `Du er den eneste admin på ${sole}. Gør en anden til admin først.`;

  const fines = await prisma.fine.findMany({
    where: { playerId: userId },
    select: { teamId: true, units: true, unitPriceKr: true, team: { select: { name: true } } },
  });
  const owed = new Map<string, { name: string; kr: number }>();
  for (const fine of fines) {
    const row = owed.get(fine.teamId) ?? { name: fine.team.name, kr: 0 };
    row.kr += fineAmount(fine);
    owed.set(fine.teamId, row);
  }
  for (const [teamId, row] of owed) {
    const paid = user.memberships.find((m) => m.teamId === teamId)?.finesPaidAt;
    if (row.kr > 0 && !paid) {
      return `Du skylder ${kr(row.kr)} i bøder på ${row.name}. Kontoen kan slettes, når de er betalt.`;
    }
  }
  return null;
}

/**
 * Deletes the account and what is theirs alone: their messages, posts, comments, votes,
 * fines received, sign-ups, notifications and push subscriptions go with the row (the
 * schema's cascades). What belongs to the team stays: fines they gave keep standing with
 * no giver, tasks they made keep standing with no maker. Their pictures — profile, chat
 * and feed — are deleted too, bytes and stored objects both. Check `deletionBlocker` first.
 */
export async function deleteAccount(userId: string) {
  const [user, messages, posts] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { photo: { select: { id: true, teamId: true } } } }),
    prisma.chatMessage.findMany({ where: { authorId: userId }, select: { teamId: true, photos: { select: { photoId: true } } } }),
    // A club post's pictures are filed under the team they were uploaded on, so each is read with its own.
    prisma.post.findMany({ where: { authorId: userId }, select: { photos: { select: { photoId: true, photo: { select: { teamId: true } } } } } }),
  ]);
  const photosByTeam = new Map<string, string[]>();
  const add = (teamId: string, photoId: string) => photosByTeam.set(teamId, [...(photosByTeam.get(teamId) ?? []), photoId]);
  if (user.photo) add(user.photo.teamId, user.photo.id);
  for (const row of messages) for (const p of row.photos) add(row.teamId, p.photoId);
  for (const row of posts) for (const p of row.photos) add(p.photo.teamId, p.photoId);

  await prisma.user.delete({ where: { id: userId } });
  // Only pictures nothing else points at go: one a teammate reused is left alone.
  for (const [teamId, ids] of photosByTeam) await discardPhotos(teamId, ids);
}

/** The name a deleted player stands under: "Slettet spiller 3". */
export function deletedPlayerName(number: number): string {
  return `Slettet spiller ${number}`;
}

/**
 * Deletes a player the way an admin does (`deletePlayer`): unlike `deleteAccount`, nothing
 * they did goes. The row stays, renamed "Slettet spiller <n>", so their fines (still owed,
 * until the new season), challenges, posts, comments, messages, votes and finished jobs stand
 * under that name. What only made sense with a person behind it goes: every membership,
 * club admin role, login (address, password, sessions), picture, push subscription and
 * notification, their place on jobs still open, their open handovers and their sign-ups for
 * activities still to come. Each deleted player gets the next number on the installation.
 */
export async function anonymizePlayer(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { photo: { select: { id: true, teamId: true } }, memberships: { select: { team: { select: { clubId: true } } } } },
  });
  // Nobody knows this password, and the address can never be signed up with.
  const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
  const now = new Date();

  for (let attempt = 0; ; attempt++) {
    try {
      await prisma.$transaction(async (tx) => {
        const last = await tx.user.aggregate({ _max: { deletedNumber: true } });
        const number = (last._max.deletedNumber ?? 0) + 1;
        await tx.user.update({
          where: { id: userId },
          data: {
            name: deletedPlayerName(number),
            email: `slettet-spiller-${number}@slettet.invalid`,
            deletedNumber: number,
            passwordHash,
            mustChangePassword: false,
            tokenVersion: { increment: 1 },
            activeTeamId: null,
            photoId: null,
          },
        });
        await tx.teamMember.deleteMany({ where: { userId } });
        await tx.clubAdmin.deleteMany({ where: { userId } });
        await tx.pushSubscription.deleteMany({ where: { userId } });
        await tx.pushPause.deleteMany({ where: { userId } });
        await tx.notification.deleteMany({ where: { userId } });
        await tx.visit.deleteMany({ where: { userId } });
        await tx.taskAssignee.deleteMany({ where: { userId, task: openTask() } });
        await tx.taskHandover.updateMany({
          where: { status: "PENDING", OR: [{ fromId: userId }, { toId: userId }] },
          data: { status: "WITHDRAWN", answeredAt: now },
        });
        await tx.activitySignup.deleteMany({ where: { userId, match: { startsAt: { gt: now } } } });
      });
      break;
    } catch (error) {
      // Two deleted at once took the same number: the second takes the next.
      const taken = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      if (!taken || attempt >= 3) throw error;
    }
  }

  if (user.photo) await discardPhotos(user.photo.teamId, [user.photo.id]);
  for (const clubId of new Set(user.memberships.map((m) => m.team.clubId))) if (clubId) await pruneClubAdmins(clubId);
}
