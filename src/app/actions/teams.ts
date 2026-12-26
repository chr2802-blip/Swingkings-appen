"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { teamDb } from "@/lib/team-db";
import { pruneClubAdmins } from "@/lib/clubs";
import { hashPassword, requireSuperAdmin, requireTeamUser, requireUser } from "@/lib/auth";
import { assertTeamAdmin, canAccessTeam, canAdministerTeam } from "@/lib/access";
import { anonymizePlayer, generateTemporaryPassword, soleAdminOf } from "@/lib/account";
import { takeAttempt } from "@/lib/rate-limit";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { field, readForm, requiredText, shirtNumber, wholeNumber } from "@/lib/form";
import { generateLinkToken, hashLinkToken, joinPath } from "@/lib/invite-links";
import { LINK_DAYS, LINK_MAX_USES } from "@/lib/invite-link-options";
import { discardReplaced, readPhotoChoice, removeStored } from "@/lib/photos";
import { isPersonalFeed, normalizeCalendarUrl } from "@/lib/ical";
import { normalizeBoxLink } from "@/lib/pay";
import { THEMES } from "@/lib/theme";
import { openTask } from "@/lib/tasks";
import { createDemoTeam, removeDemoTeam } from "@/lib/demo-team";

const ROLES = ["ADMIN", "TREASURER", "PLAYER"] as const;
const INVITE_DAYS = 14;

/** Moves which team is on screen. Grants nothing: it must already be one of theirs. */
export async function switchTeam(teamId: string) {
  const user = await requireUser();
  if (!canAccessTeam(user, teamId)) redirect("/oversigt");
  await prisma.user.update({ where: { id: user.id }, data: { activeTeamId: teamId } });
  revalidatePath("/", "layout");
  redirect("/oversigt");
}

/**
 * The settings are split over the tabs of /hold, each its own form: a field the form does
 * not carry is left as it is, so saving one tab never clears another's.
 */
const teamSchema = z.object({
  name: requiredText("Giv holdet et navn.").optional(),
  theme: z.enum(THEMES.map((t) => t.value) as [string, ...string[]]).optional(),
  finePriceKr: wholeNumber("Prisen for én bøde skal være et helt antal kroner (1–1000).", 1, 1000).optional(),
  calendarUrl: z.string().trim().max(2000).optional(),
  mobilePayLink: z.string().trim().max(500).optional(),
  duesKr: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 100_000), "Kontingentet skal være et helt antal kroner."),
});

export async function updateTeam(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireTeamUser();
  assertTeamAdmin(user, user.teamId);
  const form = readForm(teamSchema, formData);
  if (!form.ok) return fail(form.error);

  let calendarUrl: string | null = null;
  if (form.fields.calendarUrl) {
    const url = normalizeCalendarUrl(form.fields.calendarUrl);
    if (!url) return fail("Kalenderlinket er ikke en gyldig adresse. Kopiér det fra “Eksporter kalender” i KampKlar.");
    if (isPersonalFeed(url)) {
      return fail("Det er linket til din egen kalender, og der står ikke, hvem der er tilmeldt. Åbn holdet i KampKlar, og brug holdets “Eksporter kalender”.");
    }
    calendarUrl = url.toString();
  }

  let mobilePayLink: string | null = null;
  if (form.fields.mobilePayLink) {
    mobilePayLink = normalizeBoxLink(form.fields.mobilePayLink);
    if (!mobilePayLink) return fail("Linket skal være boxens eget fra MobilePay: https://qr.mobilepay.dk/box/…/pay-in");
  }

  const before = await prisma.team.findUniqueOrThrow({ where: { id: user.teamId }, select: { photoId: true } });
  const photo = await readPhotoChoice(formData, user.teamId, before.photoId);
  if (!photo.ok) return fail(photo.error);

  await prisma.team.update({
    where: { id: user.teamId },
    data: {
      // Left alone by a form that does not carry the fields.
      ...(form.fields.name !== undefined ? { name: form.fields.name } : {}),
      ...(form.fields.finePriceKr !== undefined ? { finePriceKr: form.fields.finePriceKr } : {}),
      ...(formData.has("calendarUrl") ? { calendarUrl } : {}),
      ...(formData.has("mobilePayLink") ? { mobilePayLink } : {}),
      ...(formData.has("duesKr") ? { duesKr: form.fields.duesKr } : {}),
      ...(form.fields.theme ? { theme: form.fields.theme as (typeof THEMES)[number]["value"] } : {}),
      ...(photo.photoId !== undefined ? { photoId: photo.photoId } : {}),
    },
  });
  await discardReplaced(user.teamId, before.photoId, photo.photoId);
  revalidatePath("/", "layout");
  return ok();
}

const inviteLinkSchema = z.object({
  days: z.coerce.number().refine((d) => (LINK_DAYS as readonly number[]).includes(d), "Vælg hvor længe linket gælder."),
  maxUses: z.coerce
    .number()
    .refine((n) => (LINK_MAX_USES as readonly number[]).includes(n), "Vælg hvor mange der kan bruge linket."),
});

async function makeInviteLink(teamId: string, createdById: string, days: number, maxUses: number) {
  const token = generateLinkToken();
  await teamDb(teamId).inviteLink.create({
    data: {
      teamId,
      tokenHash: hashLinkToken(token),
      maxUses,
      expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
      createdById,
    },
  });
  return joinPath(token);
}

/**
 * There is no mail server: the admin gets a link to post wherever the team talks (SMS,
 * Messenger…). Only its hash is stored, so the note carrying the path is the one time it
 * is shown; the browser puts its own origin in front of it.
 */
export async function createInviteLink(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireTeamUser();
  assertTeamAdmin(user, user.teamId);
  const form = readForm(inviteLinkSchema, formData);
  if (!form.ok) return fail(form.error);
  const path = await makeInviteLink(user.teamId, user.id, form.fields.days, form.fields.maxUses);
  revalidatePath("/hold", "layout");
  return ok(path);
}

export async function revokeInviteLink(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireTeamUser();
  assertTeamAdmin(user, user.teamId);
  await teamDb(user.teamId).inviteLink.deleteMany({ where: { id: field(formData, "linkId") } });
  revalidatePath("/hold", "layout");
  return ok();
}

const memberSchema = z.object({
  userId: z.string().min(1),
  // Left out by the dialog: roles are ticked in the members table (setMemberRole).
  role: z.enum(ROLES).optional(),
  shirtNumber,
  takesTasks: z.enum(["on", "off"]).optional(),
  duesPaid: z.enum(["on", "off"]).optional(),
  kampklarName: z.string().trim().max(120).optional(),
});

export async function updateMember(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireTeamUser();
  assertTeamAdmin(user, user.teamId);
  // The checkbox sends a hidden "off" first, so an unticked box still says something.
  const form = readForm(memberSchema, formData);
  if (!form.ok) return fail(form.error);
  const db = teamDb(user.teamId);

  const member = await db.teamMember.findFirst({ where: { userId: form.fields.userId } });
  if (!member) return fail("Spilleren er ikke på holdet længere.");

  if (member.role === "ADMIN" && form.fields.role && form.fields.role !== "ADMIN") {
    const admins = await db.teamMember.count({ where: { role: "ADMIN" } });
    if (admins <= 1) return fail("Holdet skal have mindst én admin.");
  }

  // Kontingent: marked when it is ticked and was not, so the date says when it was paid;
  // left alone by a form that does not carry the box.
  const duesPaid = formData.has("duesPaid") ? formData.getAll("duesPaid").includes("on") : undefined;
  await db.teamMember.updateMany({
    where: { userId: form.fields.userId },
    data: {
      ...(form.fields.role ? { role: form.fields.role } : {}),
      shirtNumber: form.fields.shirtNumber,
      takesTasks: formData.getAll("takesTasks").includes("on"),
      // Left alone by a form without the field; emptied, the link is gone.
      ...(form.fields.kampklarName === undefined ? {} : { kampklarName: form.fields.kampklarName || null }),
      ...(duesPaid === undefined ? {} : { duesPaidAt: duesPaid ? (member.duesPaidAt ?? new Date()) : null }),
    },
  });
  revalidatePath("/hold", "layout");
  return ok();
}

const memberRoleSchema = z.object({ userId: z.string().min(1), role: z.enum(ROLES) });

/**
 * One tick in the members table: a member's place in the stack spiller → bødekasseformand
 * → admin. The page works out which step a tick means; this only refuses losing the last admin.
 */
export async function setMemberRole(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireTeamUser();
  assertTeamAdmin(user, user.teamId);
  const form = readForm(memberRoleSchema, formData);
  if (!form.ok) return fail("Vælg en rolle.");
  const db = teamDb(user.teamId);
  const member = await db.teamMember.findFirst({ where: { userId: form.fields.userId } });
  if (!member) return fail("Spilleren er ikke på holdet længere.");
  if (member.role === "ADMIN" && form.fields.role !== "ADMIN") {
    if ((await db.teamMember.count({ where: { role: "ADMIN" } })) <= 1) return fail("Holdet skal have mindst én admin.");
  }
  await db.teamMember.updateMany({ where: { userId: form.fields.userId }, data: { role: form.fields.role } });
  revalidatePath("/hold", "layout");
  return ok();
}

const memberDuesSchema = z.object({ userId: z.string().min(1), paid: z.enum(["on", "off"]) });

/** The kontingent tick in the members table; a paid day already set is kept. */
export async function setMemberDues(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireTeamUser();
  assertTeamAdmin(user, user.teamId);
  const form = readForm(memberDuesSchema, formData);
  if (!form.ok) return fail("Kunne ikke læse krydset.");
  const db = teamDb(user.teamId);
  const member = await db.teamMember.findFirst({ where: { userId: form.fields.userId } });
  if (!member) return fail("Spilleren er ikke på holdet længere.");
  const duesPaidAt = form.fields.paid === "on" ? (member.duesPaidAt ?? new Date()) : null;
  await db.teamMember.updateMany({ where: { userId: form.fields.userId }, data: { duesPaidAt } });
  revalidatePath("/hold", "layout");
  return ok();
}

/** Removes the membership and nothing else: their fines and posts stay with the team. */
export async function removeMember(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireTeamUser();
  assertTeamAdmin(user, user.teamId);
  const userId = field(formData, "userId");
  const db = teamDb(user.teamId);
  const member = await db.teamMember.findFirst({ where: { userId } });
  if (!member) return ok();
  if (member.role === "ADMIN" && (await db.teamMember.count({ where: { role: "ADMIN" } })) <= 1) {
    return fail("Holdet skal have mindst én admin.");
  }
  // Their open jobs on this team go back to nobody, rather than waiting on somebody gone.
  await prisma.$transaction([
    db.teamMember.deleteMany({ where: { userId } }),
    // eslint-disable-next-line no-restricted-syntax -- assignees carry no teamId; the task's team is named in the filter
    prisma.taskAssignee.deleteMany({ where: { userId, task: { teamId: user.teamId, ...openTask() } } }),
  ]);
  // A club admin is always a player on one of the club's teams: off the last, the role goes.
  await pruneClubAdmins((await prisma.team.findUnique({ where: { id: user.teamId }, select: { clubId: true } }))?.clubId);
  revalidatePath("/hold", "layout");
  return ok();
}

/**
 * Deletes a player for good (`anonymizePlayer`): they are off every team and can never log
 * in again, while what they did stands under "Slettet spiller <n>" — fines they owe too, until
 * the new season. As with a password reset, an account is not one team's, so the admin must
 * be an admin on every team the player is on. Nobody deletes the super admin, themselves
 * (Profil) or a team's last admin while others are on it.
 */
export async function deletePlayer(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireTeamUser();
  assertTeamAdmin(user, user.teamId);
  const userId = field(formData, "userId");
  if (userId === user.id) return fail("Din egen konto sletter du under Profil.");
  const member = await teamDb(user.teamId).teamMember.findFirst({ where: { userId } });
  if (!member) return fail("Spilleren er ikke på holdet længere.");

  // Every team they are on is asked, which crosses teams on purpose.
  const target = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, role: true, memberships: { select: { teamId: true } } },
  });
  if (target.role === "SUPER_ADMIN") return fail("Super admin kan ikke slettes.");
  if (!target.memberships.every((m) => canAdministerTeam(user, m.teamId))) {
    return fail(`${target.name} er også på et hold, du ikke er admin på. Bed super admin om at slette spilleren.`);
  }
  const sole = await soleAdminOf(userId);
  if (sole) return fail(`${target.name} er den eneste admin på ${sole}. Gør en anden til admin først.`);

  await anonymizePlayer(userId);
  revalidatePath("/", "layout");
  return ok();
}

/**
 * A member who has forgotten their password gets a temporary one from an admin, who hands
 * it on in person or in a message: the app sends no mail. Every session of theirs ends,
 * and the next login must choose a new password (`mustChangePassword`) before anything
 * else. The temporary password is said once, in `note`, and stored only as a hash.
 *
 * An account is not one team's, so the admin must be an admin on every team the member is
 * on: otherwise the admin of one team could step into another team's chat and fines.
 * Nobody but the super admin resets the super admin, and one's own goes through Profil.
 */
export async function resetMemberPassword(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireTeamUser();
  assertTeamAdmin(user, user.teamId);
  const userId = field(formData, "userId");
  if (userId === user.id) return fail("Skift din egen adgangskode under Profil.");
  const member = await teamDb(user.teamId).teamMember.findFirst({ where: { userId } });
  if (!member) return fail("Personen er ikke på holdet.");

  // Every team they are on is asked, which crosses teams on purpose.
  const target = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, role: true, memberships: { select: { teamId: true } } },
  });
  if (target.role === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN") return fail("Super admins adgangskode kan ikke nulstilles her.");
  if (!target.memberships.every((m) => canAdministerTeam(user, m.teamId))) {
    return fail(`${target.name} er også på et hold, du ikke er admin på. Bed super admin om at nulstille den.`);
  }

  // Each one ends somebody's sessions and locks them out until they get the new password:
  // a handful an hour per admin is plenty, and a stolen admin session cannot sweep the team.
  const limit = await takeAttempt("reset", user.id);
  if (!limit.allowed) return fail(`Du har nulstillet mange adgangskoder på kort tid. Prøv igen om ${limit.retryAfterMinutes} min.`);

  const password = generateTemporaryPassword();
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(password), mustChangePassword: true, tokenVersion: { increment: 1 } },
  });
  return ok(password);
}

const createTeamSchema = z.object({
  name: requiredText("Giv holdet et navn."),
  clubId: z.string({ error: "Vælg holdets klub." }).trim().min(1, "Vælg holdets klub."),
});

/**
 * The super admin creates a team in a club — a team always has one — and a one-use link
 * for its first coach. They never join it themselves: they are on their own team only, and
 * look into any other from /admin.
 */
export async function createTeam(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireSuperAdmin();
  const form = readForm(createTeamSchema, formData);
  if (!form.ok) return fail(form.error);
  if (!(await prisma.club.count({ where: { id: form.fields.clubId } }))) return fail("Klubben findes ikke.");

  const team = await prisma.team.create({ data: { name: form.fields.name, clubId: form.fields.clubId } });
  // One place: the coach joins as a player, and is made admin under Holdindstillinger
  // (the super admin can open any team's).
  const path = await makeInviteLink(team.id, user.id, INVITE_DAYS, 1);
  revalidatePath("/", "layout");
  return ok(path);
}

export async function deleteTeam(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireSuperAdmin();
  const id = field(formData, "teamId");
  // The rows go with the team; the objects in storage do not, so their names are read first.
  const stored = await teamDb(id).photo.findMany({ where: { storageKey: { not: null } }, select: { storageKey: true } });
  const club = await prisma.team.findUnique({ where: { id }, select: { clubId: true } });
  await prisma.team.deleteMany({ where: { id } });
  await removeStored(stored.map((photo) => photo.storageKey));
  if (club?.clubId) await pruneClubAdmins(club.clubId);
  revalidatePath("/", "layout");
  return ok();
}

/**
 * Test data in production: the made-up team "Swingkings Demo" (`src/lib/demo-team.ts`).
 * The super admin does not join it; they are put on screen there as a visitor. Pressed
 * again, it is made afresh. Its players are made up and cannot log in.
 */
export async function createDemoTeamAction(): Promise<ActionResult> {
  const user = await requireSuperAdmin();
  const team = await createDemoTeam();
  await prisma.user.update({ where: { id: user.id }, data: { activeTeamId: team.id } });
  revalidatePath("/", "layout");
  return ok("Testholdet er oprettet, og du kigger på det.");
}

/** Takes the test team and its made-up players away again; nothing else is touched. */
export async function removeDemoTeamAction(): Promise<ActionResult> {
  await requireSuperAdmin();
  const gone = await removeDemoTeam();
  revalidatePath("/", "layout");
  return ok(gone.teams ? "Testholdet og dets spillere er slettet." : "Der var intet testhold.");
}

/** A super admin looks into any team without joining it. */
export async function visitTeam(teamId: string) {
  const user = await requireSuperAdmin();
  await prisma.user.update({ where: { id: user.id }, data: { activeTeamId: teamId } });
  revalidatePath("/", "layout");
  redirect("/oversigt");
}
