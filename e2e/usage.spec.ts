import { db, member, squad } from "./helpers/database";
import { expect, test } from "./helpers/fixtures";

test("opening the app counts as a visit, and the super admin sees the totals under Statistik", async ({ page, loginAs }) => {
  const { team, anna } = await squad();
  await loginAs(anna);
  await page.goto("/oversigt");
  await expect.poll(() => db.visit.count({ where: { userId: anna.id, teamId: team.id } })).toBe(1);
  // A player is not let in.
  await page.goto("/admin/statistik");
  await expect(page).toHaveURL(/\/oversigt$/);

  const root = await member(team.id, "Root");
  await db.user.update({ where: { id: root.id }, data: { role: "SUPER_ADMIN" } });
  await db.chatMessage.create({ data: { teamId: team.id, authorId: anna.id, body: "Hej" } });
  await loginAs(root);
  await page.goto("/admin/statistik");
  await expect.poll(() => db.visit.count()).toBe(2);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Statistik" })).toHaveAttribute("aria-selected", "true");
  const tab = page.getByRole("tabpanel", { name: "Statistik" });
  await expect(tab.getByRole("region", { name: "Hvor mange bruger appen" })).toContainText(/Inde i dag\s*2 af 5/);
  await expect(tab.getByRole("row", { name: /Chatbeskeder 1 1 0/ })).toBeVisible();
  await expect(tab.getByRole("row", { name: /Swingkings 5 2 2 0/ })).toBeVisible();
  await expect(tab).not.toContainText("Anna");
});

test.describe("in a phone's browser", () => {
  test.use({ installedApp: false });

  test("the gate in place of the app is not a visit", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    const asked: string[] = [];
    page.on("request", (request) => asked.push(new URL(request.url()).pathname));
    await page.goto("/oversigt");
    await expect(page.locator("html")).toHaveAttribute("data-needs-app", "");
    await page.waitForLoadState("networkidle");
    expect(asked).not.toContain("/api/visit");
    expect(await db.visit.count()).toBe(0);
  });
});
