import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./helpers/fixtures";
import { squad } from "./helpers/database";
import { openCreate } from "./helpers/create";

/** What is marked on the page once a word has been pressed twice, which marks it wherever it can be. */
async function markedBy(page: Page, words: Locator) {
  await words.dblclick();
  return page.evaluate(() => window.getSelection()?.toString().trim() ?? "");
}

test("a press on the words marks nothing on a phone, but what is typed can still be marked", async ({ page, loginAs }) => {
  const { anna } = await squad();
  await loginAs(anna);
  await page.goto("/oversigt");
  await openCreate(page, "Nyt opslag");
  const sheet = page.getByRole("dialog", { name: "Del med holdet" });
  expect(await markedBy(page, sheet.getByRole("heading", { name: "Del med holdet" }))).toBe("");

  const field = sheet.getByRole("textbox").first();
  await field.fill("bolde");
  await field.selectText();
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe("bolde");
  await expect(field).toHaveCSS("user-select", "text");
});

test("a temporary password can still be marked on a phone", async ({ page, loginAs }) => {
  const { admin } = await squad();
  await loginAs(admin);
  await page.goto("/hold/spillere");
  await page.getByRole("button", { name: "Handlinger for Anna" }).click();
  await page.getByRole("button", { name: "Nulstil adgangskode" }).click();
  const drawer = page.getByRole("dialog", { name: "Ny adgangskode til Anna" });
  await drawer.getByRole("button", { name: "Lav midlertidig kode" }).click();
  const password = drawer.getByLabel("Midlertidig adgangskode");
  await expect(password).toHaveText(/^[a-z2-9]{10}$/);
  expect(await markedBy(page, password)).toBe(await password.textContent());
});

test.describe("with a mouse", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1200, height: 800 } });

  test("words are marked as on any page", async ({ page }) => {
    await page.goto("/privatliv");
    expect(await markedBy(page, page.getByRole("heading").first())).not.toBe("");
  });
});
