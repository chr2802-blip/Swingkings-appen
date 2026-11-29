import type { Page } from "@playwright/test";

/** Presses the page's "+" ("Opret") and then the row named `row` in its drawer. */
export async function openCreate(page: Page, row: string) {
  await page.getByRole("button", { name: "Opret", exact: true }).click();
  await page.getByRole("dialog", { name: "Opret" }).getByRole("button", { name: row, exact: true }).click();
}
