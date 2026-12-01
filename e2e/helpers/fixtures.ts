import { test as base, expect, type Page } from "@playwright/test";
import { resetDatabase, sessionCookie } from "./database";

/**
 * Every test starts from an empty database, and `loginAs` puts a session straight into
 * the browser. `auth.spec.ts` drives the real login form; nothing else needs to.
 *
 * On a phone the app only opens from the home screen (`AppGate`), so every page is opened
 * as the installed app — `display-mode: standalone`, which Chromium cannot emulate, is
 * answered by `matchMedia` here. `test.use({ installedApp: false })` opens it in the browser.
 */
export const test = base.extend<{ installedApp: boolean; loginAs: (user: { id: string }) => Promise<Page> }>({
  installedApp: [true, { option: true }],
  page: async ({ page, installedApp }, provide, testInfo) => {
    if (installedApp) {
      await page.addInitScript(() => {
        const real = window.matchMedia.bind(window);
        window.matchMedia = (query: string) => {
          const list = real(query);
          if (/display-mode:\s*standalone/.test(query)) Object.defineProperty(list, "matches", { value: true });
          return list;
        };
      });
    }
    await resetDatabase();
    await provide(page);
    // The HTML report is an artifact that is not always reachable; the job log always is.
    // So a failure also writes where the page was and what it said.
    if (testInfo.status !== testInfo.expectedStatus) {
      const text = await page.locator("body").innerText({ timeout: 2000 }).catch(() => "(no body)");
      console.log(`\n--- page at failure: ${page.url()}\n${text.slice(0, 2000)}\n---`);
    }
  },
  loginAs: async ({ page, context }, provide) => {
    await provide(async (user) => {
      await context.clearCookies();
      await context.addCookies([await sessionCookie(user.id)]);
      return page;
    });
  },
});

export { expect };
