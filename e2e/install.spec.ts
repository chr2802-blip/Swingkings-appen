import { test, expect } from "./helpers/fixtures";
import { createHash, randomBytes } from "node:crypto";
import { db, squad } from "./helpers/database";

const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.119 Mobile/15E148 Safari/604.1";
const MESSENGER_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/480.0.0.40.109;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS]";
const SAMSUNG =
  "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36";
const COMPUTER = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

test("/hent-appen sends somebody signed out to the login page", async ({ page }) => {
  await page.goto("/hent-appen");
  await expect(page).toHaveURL(/\/login$/);
});

test("opened from the home screen, the app is the app and /hent-appen goes on to the team", async ({ page, loginAs }) => {
  const { anna } = await squad();
  await loginAs(anna);
  await page.goto("/oversigt");
  await expect(page.getByRole("navigation").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hej Anna!" })).toBeHidden();
  await page.goto("/hent-appen");
  await expect(page).toHaveURL(/\/oversigt$/);
});

test.describe("in a phone's browser", () => {
  test.use({ installedApp: false });

  test("every page of the app shows the way to the app instead, and logging out is the only way past", async ({ page, loginAs }) => {
    const { team, anna } = await squad();
    await loginAs(anna);
    for (const path of ["/oversigt", "/boder", "/chat", `/spiller/${anna.id}`]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "Hej Anna!" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Hent appen" })).toBeVisible();
      // The app is drawn behind the gate, but not shown.
      await expect(page.getByText(team.name, { exact: true })).toBeHidden();
      await expect(page.getByRole("button", { name: "Opret" })).toBeHidden();
    }
    await page.getByRole("button", { name: "Log ud" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("/hent-appen greets them by first name and offers the app, with no way on to the team", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    await page.goto("/hent-appen");
    await expect(page.getByRole("heading", { name: "Velkommen, Anna!" })).toBeVisible();
    await expect(page.getByText("Hent Swingkings på din telefon")).toBeVisible();
    await expect(page.getByRole("button", { name: "Hent appen" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Fortsæt/ })).toHaveCount(0);
    // Chrome on Android is the right browser: nothing to move to.
    await expect(page.getByRole("link", { name: /^Åbn i/ })).toHaveCount(0);
  });

  test("the gate says only what matters: no app picture, no minute, no App Store, no home screen note", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    await page.goto("/oversigt");
    await expect(page.getByText("Hent Swingkings på din telefon")).toBeVisible();
    await expect(page.getByText("Ligger på hjemmeskærmen og åbner som en rigtig app")).toBeVisible();
    await expect(page.getByText("Det tager under et minut")).toHaveCount(0);
    await expect(page.getByText(/App Store/)).toHaveCount(0);
    await expect(page.getByText(/Har du allerede appen/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Åbn appen" })).toHaveCount(0);
  });

  test("with the app already on the phone, the gate and /hent-appen open it instead", async ({ page, loginAs }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "getInstalledRelatedApps", {
        value: () => Promise.resolve([{ platform: "webapp", url: `${location.origin}/manifest.webmanifest` }]),
      });
    });
    const { anna } = await squad();
    await loginAs(anna);
    for (const path of ["/oversigt", "/hent-appen"]) {
      await page.goto(path);
      const open = page.getByRole("link", { name: "Åbn appen" });
      await expect(open).toHaveAttribute("href", /^intent:\/\/[^/]+\/oversigt#Intent;scheme=http;action=android\.intent\.action\.VIEW;end$/);
      await expect(page.getByRole("button", { name: "Hent appen" })).toHaveCount(0);
    }
  });

  test("the login page in Chrome on Android says nothing about browsers", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel("E-mail")).toBeVisible();
    await expect(page.getByRole("note")).toHaveCount(0);
  });
});

test.describe("in Chrome on an iPhone", () => {
  test.use({ installedApp: false, userAgent: IPHONE_CHROME });

  test("the gate sends them to Safari first, and lets them install from here as well", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    await page.goto("/oversigt");
    const open = page.getByRole("link", { name: "Åbn i Safari" });
    await expect(open).toHaveAttribute("href", /^x-safari-http:\/\/[^/]+\/hent-appen$/);
    await expect(page.getByRole("button", { name: "Hent appen" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Kopiér link" })).toBeVisible();
  });
});

test.describe("in Messenger on an iPhone", () => {
  test.use({ installedApp: false, userAgent: MESSENGER_IPHONE });

  test("an invitation link opens in Safari with one press", async ({ page }) => {
    const { team, admin } = await squad();
    const token = randomBytes(32).toString("base64url");
    await db.inviteLink.create({
      data: {
        teamId: team.id,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        maxUses: 5,
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
        createdById: admin.id,
      },
    });
    await page.goto(`/join/${token}`);
    const notice = page.getByRole("note");
    await expect(notice).toContainText("Du er ikke i Safari");
    await expect(notice.getByRole("link", { name: "Åbn i Safari" })).toHaveAttribute(
      "href",
      new RegExp(`^x-safari-http://[^/]+/join/${token}$`),
    );
  });

  test("the gate cannot install from in here, so it only shows the way out", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    await page.goto("/oversigt");
    await expect(page.getByRole("link", { name: "Åbn i Safari" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Hent appen" })).toHaveCount(0);
  });
});

test.describe("in Samsung Internet", () => {
  test.use({ installedApp: false, userAgent: SAMSUNG });

  test("the login page opens itself in Chrome with one press", async ({ page }) => {
    await page.goto("/login");
    const open = page.getByRole("note").getByRole("link", { name: "Åbn i Chrome" });
    await expect(open).toHaveAttribute("href", /^intent:\/\/[^/]+\/login#Intent;scheme=http;package=com\.android\.chrome;S\.browser_fallback_url=http%3A%2F%2F.+%2Flogin;end$/);
  });
});

test.describe("on a computer", () => {
  test.use({ installedApp: false, viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, userAgent: COMPUTER });

  test("the app works in the browser, and /hent-appen lets them go on to the team", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    await page.goto("/oversigt");
    await expect(page.getByRole("heading", { name: "Hej Anna!" })).toBeHidden();
    await expect(page.getByRole("link", { name: "Min profil" })).toBeVisible();
    await page.goto("/hent-appen");
    await page.getByRole("link", { name: "Fortsæt til holdet, Anna →" }).click();
    await expect(page).toHaveURL(/\/oversigt$/);
  });
});
