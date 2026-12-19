import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, verifyPassword } from "@/lib/auth";
import { TEMPORARY_PASSWORD_LENGTH, deletedPlayerName, deletionBlocker, generateTemporaryPassword } from "@/lib/account";
import { deletePlayer, resetMemberPassword } from "@/app/actions/teams";
import { deleteMyAccount, setNewPassword, changePassword } from "@/app/actions/profile";
import { login } from "@/app/actions/auth";
import { TEST_PASSWORD, formData, joinTeam, makeMember, makePhoto, makeSquad, makeTeam, makeUser, signIn } from "../helpers/factories";
import { cookieStore, SESSION_COOKIE_NAME, setClientIp } from "../helpers/next-mocks";
import { expectDenied, expectRedirect, expectRedirectToLogin } from "../helpers/expect";

const fine = (teamId: string, playerId: string, issuedById: string, units = 2) =>
  prisma.fine.create({ data: { teamId, playerId, issuedById, reason: "For sent", units, unitPriceKr: 10 } });

describe("generateTemporaryPassword", () => {
  it("is long enough, unambiguous and different each time", () => {
    const passwords = Array.from({ length: 50 }, generateTemporaryPassword);
    for (const p of passwords) {
      expect(p).toHaveLength(TEMPORARY_PASSWORD_LENGTH);
      expect(p).toMatch(/^[a-km-np-z2-9]+$/);
    }
    expect(new Set(passwords).size).toBe(50);
  });
});

describe("resetMemberPassword", () => {
  it("gives a temporary password, ends their sessions and makes the next login choose a new one", async () => {
    const { admin, anna } = await makeSquad();
    await signIn(anna);
    const annasCookie = cookieStore.get(SESSION_COOKIE_NAME)!;

    await signIn(admin);
    const result = await resetMemberPassword(undefined, formData({ userId: anna.id }));
    expect(result?.ok).toBe(true);
    const password = result?.ok ? result.note! : "";
    expect(password).toHaveLength(TEMPORARY_PASSWORD_LENGTH);

    const row = await prisma.user.findUniqueOrThrow({ where: { id: anna.id } });
    expect(row.mustChangePassword).toBe(true);
    expect(await verifyPassword(password, row.passwordHash)).toBe(true);
    expect(await verifyPassword(TEST_PASSWORD, row.passwordHash)).toBe(false);

    cookieStore.set(SESSION_COOKIE_NAME, annasCookie);
    expect(await getCurrentUser()).toBeNull();

    await expectRedirect(() => login(undefined, formData({ email: anna.email, password })), "/ny-adgangskode");
    expect((await getCurrentUser())?.mustChangePassword).toBe(true);
  });

  it("is for admins only", async () => {
    const { treasurer, anna, bo } = await makeSquad();
    for (const who of [treasurer, anna]) {
      await signIn(who);
      await expectDenied(() => resetMemberPassword(undefined, formData({ userId: bo.id })));
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { id: bo.id } })).mustChangePassword).toBe(false);
  });

  it("does not reach another team's member, oneself or the super admin", async () => {
    const { team, admin } = await makeSquad();
    const other = await makeSquad("Andre");
    await signIn(admin);
    expect(await resetMemberPassword(undefined, formData({ userId: other.anna.id }))).toEqual({ ok: false, error: "Personen er ikke på holdet." });
    expect(await resetMemberPassword(undefined, formData({ userId: admin.id }))).toEqual({
      ok: false,
      error: "Skift din egen adgangskode under Profil.",
    });

    const boss = await makeUser({ name: "Boss", role: "SUPER_ADMIN" });
    await joinTeam(boss.id, team.id);
    expect(await resetMemberPassword(undefined, formData({ userId: boss.id }))).toEqual({
      ok: false,
      error: "Super admins adgangskode kan ikke nulstilles her.",
    });
  });

  it("refuses a member who is also on a team the admin does not run", async () => {
    const { admin, anna } = await makeSquad();
    const other = await makeTeam("Andre");
    await joinTeam(anna.id, other.id);
    await signIn(admin);
    expect(await resetMemberPassword(undefined, formData({ userId: anna.id }))).toEqual({
      ok: false,
      error: "Anna er også på et hold, du ikke er admin på. Bed super admin om at nulstille den.",
    });

    // An admin on both teams may.
    await joinTeam(admin.id, other.id, "ADMIN");
    await signIn(admin);
    expect((await resetMemberPassword(undefined, formData({ userId: anna.id })))?.ok).toBe(true);
  });

  it("is open to the super admin across teams", async () => {
    const { team, anna } = await makeSquad();
    await joinTeam(anna.id, (await makeTeam("Andre")).id);
    const boss = await makeUser({ name: "Boss", role: "SUPER_ADMIN" });
    await prisma.user.update({ where: { id: boss.id }, data: { activeTeamId: team.id } });
    await signIn(boss);
    expect((await resetMemberPassword(undefined, formData({ userId: anna.id })))?.ok).toBe(true);
  });

  it("gives ten temporary passwords an hour per admin, and no more", async () => {
    const { team, admin, anna } = await makeSquad();
    const second = await makeMember(team.id, "Andenadmin", "ADMIN");
    await signIn(admin);
    for (let i = 0; i < 10; i++) expect((await resetMemberPassword(undefined, formData({ userId: anna.id })))?.ok).toBe(true);
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: anna.id } })).passwordHash;
    expect(await resetMemberPassword(undefined, formData({ userId: anna.id }))).toEqual({
      ok: false,
      error: expect.stringMatching(/^Du har nulstillet mange adgangskoder på kort tid\. Prøv igen om \d+ min\.$/),
    });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: anna.id } })).passwordHash).toBe(before);

    // Counted per admin: the other admin may still.
    await signIn(second);
    expect((await resetMemberPassword(undefined, formData({ userId: anna.id })))?.ok).toBe(true);
  });

  it("counts nothing for a reset that is refused", async () => {
    const { admin } = await makeSquad();
    const other = await makeSquad("Andre");
    await signIn(admin);
    for (let i = 0; i < 12; i++) await resetMemberPassword(undefined, formData({ userId: other.anna.id }));
    expect(await prisma.loginAttempt.count()).toBe(0);
  });
});

describe("setNewPassword", () => {
  it("replaces the temporary password and lets them in", async () => {
    const { team } = await makeSquad();
    const anna = await makeMember(team.id, "Anna2");
    await prisma.user.update({ where: { id: anna.id }, data: { mustChangePassword: true } });
    await signIn(anna);

    expect(await setNewPassword(undefined, formData({ next: "kort" }))).toEqual({
      ok: false,
      error: "Adgangskoden skal være mindst 8 tegn.",
    });
    await expectRedirect(() => setNewPassword(undefined, formData({ next: "min-egen-kode" })), "/oversigt");
    const row = await prisma.user.findUniqueOrThrow({ where: { id: anna.id } });
    expect(row.mustChangePassword).toBe(false);
    expect(await verifyPassword("min-egen-kode", row.passwordHash)).toBe(true);
    expect((await getCurrentUser())?.id).toBe(anna.id);
  });

  it("is only for somebody with a temporary password", async () => {
    const user = await makeUser();
    await signIn(user);
    expect(await setNewPassword(undefined, formData({ next: "min-egen-kode" }))).toEqual({
      ok: false,
      error: "Skift din adgangskode under Profil.",
    });
  });

  it("is also cleared by changing the password the ordinary way", async () => {
    const user = await makeUser();
    await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: true } });
    await signIn(user);
    await changePassword(undefined, formData({ current: TEST_PASSWORD, next: "min-egen-kode" }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).mustChangePassword).toBe(false);
  });

  it("needs a session", async () => {
    await expectRedirectToLogin(() => setNewPassword(undefined, formData({ next: "min-egen-kode" })));
  });
});

describe("deleteMyAccount", () => {
  it("deletes the account and what is theirs, and leaves the fines they gave standing", async () => {
    const { team, anna, bo } = await makeSquad();
    const given = await fine(team.id, bo.id, anna.id);
    const [profilePhoto, chatPhoto, postPhoto] = await Promise.all([makePhoto(team.id), makePhoto(team.id), makePhoto(team.id)]);
    await prisma.user.update({ where: { id: anna.id }, data: { photoId: profilePhoto.id } });
    await prisma.chatMessage.create({
      data: { teamId: team.id, authorId: anna.id, body: "Hej", photos: { create: { photoId: chatPhoto.id, position: 0 } } },
    });
    await prisma.post.create({
      data: { teamId: team.id, authorId: anna.id, body: "Kamp", photos: { create: { photoId: postPhoto.id, position: 0 } } },
    });
    await signIn(anna);

    await expectRedirect(() => deleteMyAccount(undefined, formData({ password: TEST_PASSWORD })), "/login?slettet=1");

    expect(await prisma.user.findUnique({ where: { id: anna.id } })).toBeNull();
    expect(await prisma.teamMember.count({ where: { userId: anna.id } })).toBe(0);
    expect(await prisma.chatMessage.count({ where: { teamId: team.id } })).toBe(0);
    expect(await prisma.post.count({ where: { teamId: team.id } })).toBe(0);
    expect(await prisma.photo.count({ where: { id: { in: [profilePhoto.id, chatPhoto.id, postPhoto.id] } } })).toBe(0);
    expect(await prisma.fine.findUniqueOrThrow({ where: { id: given.id } })).toMatchObject({ playerId: bo.id, issuedById: null });
    expect(cookieStore.get(SESSION_COOKIE_NAME)).toBeUndefined();
  });

  it("asks for the password", async () => {
    const { anna } = await makeSquad();
    await signIn(anna);
    expect(await deleteMyAccount(undefined, formData({}))).toEqual({ ok: false, error: "Skriv din adgangskode." });
    expect(await deleteMyAccount(undefined, formData({ password: "forkert" }))).toEqual({ ok: false, error: "Adgangskoden er forkert." });
    expect(await prisma.user.findUnique({ where: { id: anna.id } })).not.toBeNull();
  });

  it("stops guessing the password after eight wrong ones, even the right one, for that person only", async () => {
    const { anna, bo } = await makeSquad();
    await signIn(anna);
    for (let i = 0; i < 8; i++) {
      expect(await deleteMyAccount(undefined, formData({ password: `forkert-${i}` }))).toEqual({ ok: false, error: "Adgangskoden er forkert." });
    }
    // Counted per person, from any address.
    setClientIp("198.51.100.9");
    expect(await deleteMyAccount(undefined, formData({ password: TEST_PASSWORD }))).toEqual({
      ok: false,
      error: expect.stringMatching(/^For mange forkerte forsøg\. Prøv igen om \d+ min\.$/),
    });
    expect(await prisma.user.findUnique({ where: { id: anna.id } })).not.toBeNull();

    // Somebody else is not held up.
    await signIn(bo);
    await expectRedirect(() => deleteMyAccount(undefined, formData({ password: TEST_PASSWORD })), "/login?slettet=1");
  });

  it("is refused while fines are owed, also on a team they have left, until they are marked paid", async () => {
    const { team, treasurer, anna } = await makeSquad();
    await fine(team.id, anna.id, treasurer.id, 3);
    await signIn(anna);
    const owes = { ok: false, error: "Du skylder 30 kr i bøder på Swingkings. Kontoen kan slettes, når de er betalt." };
    expect(await deleteMyAccount(undefined, formData({ password: TEST_PASSWORD }))).toEqual(owes);

    await prisma.teamMember.update({ where: { userId_teamId: { userId: anna.id, teamId: team.id } }, data: { finesPaidAt: new Date() } });
    expect(await deletionBlocker(anna.id)).toBeNull();

    await prisma.teamMember.delete({ where: { userId_teamId: { userId: anna.id, teamId: team.id } } });
    expect(await deleteMyAccount(undefined, formData({ password: TEST_PASSWORD }))).toEqual(owes);
  });

  it("counts a won challenge against what is owed", async () => {
    const { team, treasurer, anna } = await makeSquad();
    await fine(team.id, anna.id, treasurer.id, 2);
    await fine(team.id, anna.id, treasurer.id, -2);
    expect(await deletionBlocker(anna.id)).toBeNull();
  });

  it("is refused for a team's last admin while others are on it, and for the super admin", async () => {
    const { admin } = await makeSquad();
    await signIn(admin);
    expect(await deleteMyAccount(undefined, formData({ password: TEST_PASSWORD }))).toEqual({
      ok: false,
      error: "Du er den eneste admin på Swingkings. Gør en anden til admin først.",
    });

    const alone = await makeMember((await makeTeam("Alene")).id, "Solo", "ADMIN");
    expect(await deletionBlocker(alone.id)).toBeNull();

    const boss = await makeUser({ name: "Boss", role: "SUPER_ADMIN" });
    expect(await deletionBlocker(boss.id)).toBe("Super admin kan ikke slette sin konto.");
  });

  it("needs a session", async () => {
    await expectRedirectToLogin(() => deleteMyAccount(undefined, formData({ password: TEST_PASSWORD })));
  });
});

describe("deletePlayer", () => {
  it("keeps everything they did under \"Slettet spiller 1\", and ends their login and place on the team", async () => {
    const { team, admin, anna, bo } = await makeSquad();
    const photo = await makePhoto(team.id);
    await prisma.user.update({ where: { id: anna.id }, data: { photoId: photo.id, activeTeamId: team.id } });
    await fine(team.id, anna.id, admin.id, 3);
    const given = await fine(team.id, bo.id, anna.id);
    const post = await prisma.post.create({ data: { teamId: team.id, authorId: anna.id, body: "Godt spillet" } });
    const message = await prisma.chatMessage.create({ data: { teamId: team.id, authorId: anna.id, body: "Hej" } });
    const day = 24 * 60 * 60 * 1000;
    const [past, coming] = await Promise.all([
      prisma.match.create({ data: { teamId: team.id, title: "Før", startsAt: new Date(Date.now() - 7 * day) } }),
      prisma.match.create({ data: { teamId: team.id, title: "Snart", startsAt: new Date(Date.now() + 7 * day) } }),
    ]);
    await prisma.activitySignup.createMany({
      data: [past, coming].map((m) => ({ teamId: team.id, matchId: m.id, userId: anna.id, going: true })),
    });
    const [openJob, doneJob] = await Promise.all([
      prisma.task.create({ data: { teamId: team.id, matchId: coming.id, title: "Tøjvask", assignees: { create: { userId: anna.id } } } }),
      prisma.task.create({ data: { teamId: team.id, matchId: past.id, title: "Kørsel", assignees: { create: { userId: anna.id } } } }),
    ]);
    const handover = await prisma.taskHandover.create({ data: { teamId: team.id, taskId: openJob.id, fromId: anna.id, toId: bo.id } });
    await prisma.pushSubscription.create({ data: { userId: anna.id, endpoint: "https://push.example/anna", p256dh: "k", auth: "a" } });
    await prisma.notification.create({
      data: { teamId: team.id, userId: anna.id, category: "FINES", title: "Bøde", body: "Du fik en bøde", url: "/boder" },
    });
    await signIn(anna);
    const annasCookie = cookieStore.get(SESSION_COOKIE_NAME)!;

    await signIn(admin);
    expect(await deletePlayer(undefined, formData({ userId: anna.id }))).toEqual({ ok: true });

    const row = await prisma.user.findUniqueOrThrow({ where: { id: anna.id } });
    expect(row).toMatchObject({ name: "Slettet spiller 1", deletedNumber: 1, photoId: null, activeTeamId: null });
    expect(row.email).not.toBe(anna.email);
    expect(await verifyPassword(TEST_PASSWORD, row.passwordHash)).toBe(false);
    expect(await login(undefined, formData({ email: anna.email, password: TEST_PASSWORD }))).toEqual({
      error: "Forkert e-mail eller adgangskode.",
    });
    cookieStore.set(SESSION_COOKIE_NAME, annasCookie);
    expect(await getCurrentUser()).toBeNull();

    // What they did stands, under the new name.
    expect(await prisma.teamMember.count({ where: { userId: anna.id } })).toBe(0);
    expect(await prisma.fine.count({ where: { playerId: anna.id } })).toBe(1);
    expect((await prisma.fine.findUniqueOrThrow({ where: { id: given.id } })).issuedById).toBe(anna.id);
    expect(await prisma.post.count({ where: { id: post.id } })).toBe(1);
    expect(await prisma.chatMessage.count({ where: { id: message.id } })).toBe(1);
    expect(await prisma.activitySignup.findMany({ where: { userId: anna.id }, select: { matchId: true } })).toEqual([{ matchId: past.id }]);
    expect(await prisma.taskAssignee.findMany({ where: { userId: anna.id }, select: { taskId: true } })).toEqual([{ taskId: doneJob.id }]);
    expect((await prisma.taskHandover.findUniqueOrThrow({ where: { id: handover.id } })).status).toBe("WITHDRAWN");

    // What only made sense with a person behind it goes.
    expect(await prisma.photo.count({ where: { id: photo.id } })).toBe(0);
    expect(await prisma.pushSubscription.count({ where: { userId: anna.id } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: anna.id } })).toBe(0);
  });

  it("numbers each deleted player, so two are told apart", async () => {
    const { admin, anna, bo } = await makeSquad();
    await signIn(admin);
    await deletePlayer(undefined, formData({ userId: anna.id }));
    await deletePlayer(undefined, formData({ userId: bo.id }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: bo.id } })).name).toBe(deletedPlayerName(2));
  });

  it("is for admins only", async () => {
    const { treasurer, anna, bo } = await makeSquad();
    for (const who of [treasurer, anna]) {
      await signIn(who);
      await expectDenied(() => deletePlayer(undefined, formData({ userId: bo.id })));
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { id: bo.id } })).deletedNumber).toBeNull();
  });

  it("does not reach another team's player, oneself or the super admin", async () => {
    const { team, admin } = await makeSquad();
    const other = await makeSquad("Andre");
    await signIn(admin);
    expect(await deletePlayer(undefined, formData({ userId: other.anna.id }))).toEqual({
      ok: false,
      error: "Spilleren er ikke på holdet længere.",
    });
    expect(await deletePlayer(undefined, formData({ userId: admin.id }))).toEqual({
      ok: false,
      error: "Din egen konto sletter du under Profil.",
    });
    const boss = await makeUser({ name: "Boss", role: "SUPER_ADMIN" });
    await joinTeam(boss.id, team.id);
    expect(await deletePlayer(undefined, formData({ userId: boss.id }))).toEqual({ ok: false, error: "Super admin kan ikke slettes." });
    expect(await prisma.user.count({ where: { deletedNumber: { not: null } } })).toBe(0);
  });

  it("refuses a player on a team the admin does not run, and a team's last admin", async () => {
    const { admin, anna } = await makeSquad();
    const other = await makeTeam("Andre");
    await joinTeam(anna.id, other.id, "ADMIN");
    await makeMember(other.id, "Carl");
    await signIn(admin);
    expect(await deletePlayer(undefined, formData({ userId: anna.id }))).toEqual({
      ok: false,
      error: "Anna er også på et hold, du ikke er admin på. Bed super admin om at slette spilleren.",
    });

    // The super admin runs every team, but Anna is the only admin of Andre, where Carl plays too.
    const superBoss = await makeUser({ name: "Boss", role: "SUPER_ADMIN" });
    await prisma.user.update({ where: { id: superBoss.id }, data: { activeTeamId: other.id } });
    await signIn(superBoss);
    expect(await deletePlayer(undefined, formData({ userId: anna.id }))).toEqual({
      ok: false,
      error: "Anna er den eneste admin på Andre. Gør en anden til admin først.",
    });
  });
});
