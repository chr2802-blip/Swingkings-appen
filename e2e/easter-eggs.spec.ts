import { test, expect } from "./helpers/fixtures";
import { db, squad } from "./helpers/database";
import { parseLocalDateTime, readInZone } from "../src/lib/time";

test.describe("tabertrøjen", () => {
  test("is worn on the board and the player's page by whoever lost the most challenges", async ({ page, loginAs }) => {
    const { team, anna, bo, admin } = await squad();
    const lost = (winnerId: string, loserId: string) =>
      db.challenge.create({
        data: { teamId: team.id, reportedById: winnerId, winnerId, loserId, description: "Straffe", units: 1, status: "SETTLED" },
      });
    await lost(anna.id, bo.id);
    await lost(admin.id, bo.id);
    await lost(bo.id, anna.id);
    await loginAs(anna);

    await page.goto("/boder");
    const board = page.getByRole("list").filter({ has: page.getByText("Bo", { exact: true }) });
    await expect(board.getByRole("link", { name: /Bo \(tabertrøjen\)/ })).toBeVisible();
    await expect(board.getByRole("link", { name: /Anna.*\(tabertrøjen\)/ })).toHaveCount(0);

    await page.goto(`/spiller/${bo.id}`);
    await expect(page.getByText("Tabertrøjen · 2 tabte")).toBeVisible();
    await page.goto(`/spiller/${anna.id}`);
    await expect(page.getByText(/Tabertrøjen/)).toHaveCount(0);
  });
});

test.describe("the night before a match", () => {
  // The match is the day after tomorrow at 14:00, so it is ahead on the server's own clock;
  // the phone's clock says it is the night before.
  const day = readInZone(new Date(Date.now() + 2 * 86_400_000), "yyyy-MM-dd");
  const kickoff = parseLocalDateTime(`${day}T14:00`)!;

  test("the front page after midnight says go to sleep, once", async ({ page, loginAs }) => {
    const { team, anna } = await squad();
    await db.match.create({ data: { teamId: team.id, title: "Swingkings - Hvidovre", opponent: "Hvidovre", startsAt: kickoff } });
    await page.clock.setFixedTime(parseLocalDateTime(`${day}T00:30`)!);
    await loginAs(anna);

    await page.goto("/oversigt");
    const night = page.getByRole("dialog", { name: "Burde du ikke sove?" });
    await expect(night).toContainText("Der er kamp mod Hvidovre kl. 14:00 i dag");
    await expect(night.locator('img[src*="glem-det"]')).toBeVisible();
    await night.getByRole("button", { name: "Ja ja, godnat 😴" }).click();
    await expect(night).toBeHidden();

    // Once a night: back on the front page, it lets them be.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Hej Anna!" }).or(page.getByRole("navigation").first())).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Burde du ikke sove?" })).toHaveCount(0);
  });

  test("says nothing in the daytime", async ({ page, loginAs }) => {
    const { team, anna } = await squad();
    await db.match.create({ data: { teamId: team.id, title: "Swingkings - Hvidovre", opponent: "Hvidovre", startsAt: kickoff } });
    await page.clock.setFixedTime(parseLocalDateTime(`${day}T09:00`)!);
    await loginAs(anna);
    await page.goto("/oversigt");
    await expect(page.getByRole("navigation").first()).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Burde du ikke sove?" })).toHaveCount(0);
  });
});

test.describe("words in the chat", () => {
  test("a victory rains down the screen; a plain message does not", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    await page.goto("/chat");
    const box = page.getByRole("textbox", { name: "Besked" });

    await box.fill("Hej alle");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Hej alle")).toBeVisible();
    // Sent and cleared: the next words are not wiped by the first message's answer.
    await expect(box).toHaveValue("");
    await expect(page.locator("[data-rain]")).toHaveCount(0);

    await box.fill("SEJR i dag!");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("SEJR i dag!")).toBeVisible();
    await expect(page.locator("[data-rain]")).toHaveAttribute("data-rain", "🎉🏆🥳⚽");
    // It falls once and is gone.
    await expect(page.locator("[data-rain]")).toHaveCount(0);
  });

  test("the words already in the chat do not rain when it is opened", async ({ page, loginAs }) => {
    const { team, anna } = await squad();
    await db.chatMessage.create({ data: { teamId: team.id, authorId: anna.id, body: "Øl efter kampen?" } });
    await loginAs(anna);
    await page.goto("/chat");
    await expect(page.getByText("Øl efter kampen?")).toBeVisible();
    await expect(page.locator("[data-rain]")).toHaveCount(0);
  });
});
