import { test, expect } from "./helpers/fixtures";
import { db, squad } from "./helpers/database";
import { choose } from "./helpers/select";

test("every page's + ends in Feedback eller fejl, alone where the page has nothing to make", async ({ page, loginAs }) => {
  const { anna } = await squad();
  await loginAs(anna);
  const plus = page.getByRole("button", { name: "Opret", exact: true });
  const menu = page.getByRole("dialog", { name: "Opret" });

  // The fine box's own rows, and feedback last.
  await page.goto("/boder");
  await plus.click();
  await expect(menu.locator("li button")).toHaveText([/Giv bøde/, /Meld udfordring/, /Feedback eller fejl/]);
  await plus.click();
  await expect(menu).toBeHidden();

  // The seasons page makes nothing: the + is there for feedback alone.
  await page.goto("/hold/saesoner");
  await plus.click();
  await expect(menu.locator("li button")).toHaveText([/Feedback eller fejl/]);
});

test("a player reports a bug with the error the app caught, and the super admin reads it under Admin", async ({ page, loginAs }) => {
  const { team, anna } = await squad();
  const root = await db.user.create({
    data: { email: "root@e2e.dk", name: "Root", passwordHash: "x", role: "SUPER_ADMIN", activeTeamId: team.id, memberships: { create: { teamId: team.id } } },
  });
  await loginAs(anna);
  await page.goto("/hold/saesoner");
  await expect(page.getByRole("button", { name: "Opret", exact: true })).toBeVisible();
  // Something breaks on the page, out of anybody's hands.
  await page.evaluate(() => setTimeout(() => {
    throw new Error("Boom på sæsonerne");
  }));
  await page.getByRole("button", { name: "Opret", exact: true }).click();
  await page.getByRole("dialog", { name: "Opret" }).getByRole("button", { name: "Feedback eller fejl" }).click();
  const sheet = page.getByRole("dialog", { name: "Feedback eller fejl" });
  await expect(sheet.getByLabel("Fejlmeddelelse (valgfri)")).toHaveValue(/^Boom på sæsonerne/);
  // A caught error makes it a bug report to begin with.
  await expect(sheet.getByLabel("Hvad drejer det sig om?")).toContainText("Fejl – noget virker ikke");
  // Nothing written: the browser stops it.
  await sheet.getByRole("button", { name: "Send" }).click();
  await expect(sheet.getByLabel("Hvad skete der?")).toBeFocused();
  await sheet.getByLabel("Hvad skete der?").fill("Mit billede forsvandt, da jeg gemte.");
  await sheet.getByRole("button", { name: "Send" }).click();
  await expect(sheet.getByRole("status")).toHaveText(/Tak! Det er sendt/);
  await sheet.getByRole("button", { name: "Færdig" }).click();
  await expect(sheet).toBeHidden();

  const saved = await db.feedback.findFirstOrThrow();
  expect(saved).toMatchObject({ kind: "BUG", message: "Mit billede forsvandt, da jeg gemte.", path: "/hold/saesoner", teamId: team.id });
  expect(saved.errorText).toMatch(/^Boom på sæsonerne/);
  expect(saved.userAgent).toBeTruthy();
  // The super admin is told, on their team's bell.
  expect(await db.notification.findFirst({ where: { userId: root.id } })).toMatchObject({ title: "Fejl fra Anna", url: "/admin/feedback" });

  await loginAs(root);
  await page.goto("/admin/feedback");
  await expect(page.getByRole("tab", { name: "Feedback (1)" })).toBeVisible();
  const card = page.getByRole("article", { name: "Fejl fra Anna" });
  await expect(card).toContainText("Mit billede forsvandt, da jeg gemte.");
  await expect(card).toContainText("/hold/saesoner");
  await card.getByText("Fejlmeddelelse").click();
  await expect(card.getByText(/Boom på sæsonerne/)).toBeVisible();
  await card.getByRole("button", { name: "Markér som klaret" }).click();
  await expect(card.getByText("Klaret", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Feedback", exact: true })).toBeVisible();
  expect((await db.feedback.findFirstOrThrow()).handledAt).not.toBeNull();
});

test("an idea needs no error, and is chosen in the drop-down", async ({ page, loginAs }) => {
  const { anna } = await squad();
  await loginAs(anna);
  await page.goto("/aktiviteter");
  await page.getByRole("button", { name: "Opret", exact: true }).click();
  await page.getByRole("dialog", { name: "Opret" }).getByRole("button", { name: "Feedback eller fejl" }).click();
  const sheet = page.getByRole("dialog", { name: "Feedback eller fejl" });
  await choose(sheet.getByLabel("Hvad drejer det sig om?"), "Fejl – noget virker ikke");
  await choose(sheet.getByLabel("Hvad drejer det sig om?"), "Idé, ros eller ris");
  await sheet.getByLabel("Hvad skete der?").fill("Kan vi få kampene i kalenderen?");
  await sheet.getByRole("button", { name: "Send" }).click();
  await expect(sheet.getByRole("status")).toBeVisible();
  expect(await db.feedback.findFirstOrThrow()).toMatchObject({ kind: "IDEA", errorText: null, path: "/aktiviteter" });
});
