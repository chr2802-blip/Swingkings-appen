import { test, expect } from "./helpers/fixtures";
import { createHash, randomBytes } from "node:crypto";
import { db, squad } from "./helpers/database";

const SAFARI_18 =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
// iOS 26 keeps saying "iPhone OS 18_6"; only Safari's own version tells.
const SAFARI_26 =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.119 Mobile/15E148 Safari/604.1";
const MESSENGER_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/480.0.0.40.109;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS]";
const MESSENGER_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.63 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/480.0.0.40.109;]";
const SAMSUNG =
  "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36";
const FIREFOX_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/140.0 Mobile/15E148 Safari/605.1.15";
const COMPUTER = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

async function invitation() {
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
  return token;
}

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

  test("“Fortsæt uden appen” on /hent-appen and the gate is no way past", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    for (const path of ["/hent-appen", "/oversigt"]) {
      await page.goto(path);
      await page.getByRole("button", { name: "Fortsæt uden appen →" }).click();
      const dialog = page.getByRole("dialog", { name: "Glem det!" });
      await expect(dialog.getByText("Glem det! Få den nu bare downloaded.")).toBeVisible();
      await expect(dialog.locator('img[src*="glem-det"]')).toBeVisible();
      await dialog.getByRole("button", { name: "Okay, okay… jeg henter den" }).click();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("button", { name: "Hent appen" })).toBeVisible();
    }
  });

  test("the gate says only what matters: no list of benefits, no minute, no App Store, no home screen note", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    await page.goto("/oversigt");
    await expect(page.getByText("Hent Swingkings på din telefon")).toBeVisible();
    await expect(page.getByText("Ligger på hjemmeskærmen og åbner som en rigtig app")).toHaveCount(0);
    await expect(page.getByText("Det tager under et minut")).toHaveCount(0);
    await expect(page.getByText(/App Store/)).toHaveCount(0);
    await expect(page.getByText(/Har du allerede appen/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Åbn appen" })).toHaveCount(0);
  });

  test("with the app already on the phone, the gate and /hent-appen open it", async ({ page, loginAs }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "getInstalledRelatedApps", {
        value: () => Promise.resolve([{ platform: "webapp", url: `${location.origin}/manifest.webmanifest` }]),
      });
    });
    const { anna } = await squad();
    await loginAs(anna);
    for (const path of ["/oversigt", "/hent-appen"]) {
      await page.goto(path);
      // A plain link to the front page: Android hands it to the installed app.
      await expect(page.getByRole("link", { name: "Åbn appen" })).toHaveAttribute("href", /^http:\/\/[^/]+\/$/);
      const note = page.getByRole("note", { name: "Appen er på din telefon" });
      await expect(note).toContainText("Find Swingkings på din startskærm");
      await expect(note).toContainText("Åbn i app");
      await expect(page.getByRole("button", { name: "Hent appen" })).toHaveCount(0);
    }
  });

  test("the login page in Chrome on Android says nothing about browsers", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel("E-mail")).toBeVisible();
    await expect(page.getByRole("note")).toHaveCount(0);
  });
});

for (const [ua, version, first, other, otherFirst] of [
  [SAFARI_26, "26", "Tryk på Mere ved adressefeltet", "Vis trinene for iOS 18 og ældre", "Tryk på Del i bjælken nederst"],
  [SAFARI_18, "18", "Tryk på Del i bjælken nederst", "Vis trinene for iOS 26", "Tryk på Mere ved adressefeltet"],
] as const) {
  test.describe(`in Safari on iOS ${version}`, () => {
    test.use({ installedApp: false, userAgent: ua });

    test("the guide shows this iPhone's steps, and the other look's on request", async ({ page, loginAs }) => {
      const { anna } = await squad();
      await loginAs(anna);
      await page.goto("/hent-appen");
      await page.getByRole("button", { name: "Hent appen" }).click();
      const guide = page.getByRole("dialog", { name: "Hent appen på din iPhone" });
      const steps = guide.getByRole("listitem");
      await expect(steps.first()).toContainText(first);
      await expect(guide).toContainText("Ser det anderledes ud?");
      await guide.getByRole("button", { name: other }).click();
      await expect(steps.first()).toContainText(otherFirst);
      await expect(guide.getByRole("button", { name: other })).toHaveCount(0);
    });

    test("the app being added takes the status bar style that suits this iOS", async ({ page }) => {
      await page.goto("/hent-appen");
      const style = page.locator('meta[name="apple-mobile-web-app-status-bar-style"]');
      // iOS 26 draws a haze over "black-translucent"; without the tag it takes the team's colour.
      if (version === "26") await expect(style).toHaveCount(0);
      else await expect(style).toHaveAttribute("content", "black-translucent");
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#2661ad");
    });
  });
}

test.describe("in Chrome on an iPhone", () => {
  test.use({ installedApp: false, userAgent: IPHONE_CHROME });

  test("the gate installs from here, sending them nowhere", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    await page.goto("/oversigt");
    await expect(page.getByRole("link", { name: "Åbn i Safari" })).toHaveCount(0);
    await page.getByRole("button", { name: "Hent appen" }).click();
    const guide = page.getByRole("dialog", { name: "Hent appen på din iPhone" });
    await expect(guide).toContainText("her i Chrome");
    // Chrome draws its own bars, the same on every iOS: one set of steps.
    await expect(guide).not.toContainText("Ser det anderledes ud?");
  });

  test("the login page is the form, with no word about Safari", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel("E-mail")).toBeVisible();
    await expect(page.getByRole("note")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Åbn i Safari" })).toHaveCount(0);
  });
});

test.describe("in Messenger on an iPhone", () => {
  test.use({ installedApp: false, userAgent: MESSENGER_IPHONE });

  test("an invitation link has no form, only the way to Safari: the app's menu or the link", async ({ page }) => {
    const token = await invitation();
    await page.goto(`/join/${token}`);
    const move = page.getByRole("region", { name: "Åbn i Safari" });
    await expect(move).toContainText("Appen kan ikke hentes inde i Messenger");
    await expect(move).toContainText("Åbn i ekstern browser");
    // No button: nothing opens Safari from in there, so nothing pretends to.
    await expect(page.getByRole("link", { name: "Åbn i Safari" })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/join/${token}$`));
    // The link to copy by hand is the invitation itself, not the front page.
    await expect(move.getByRole("button", { name: "Kopiér link" })).toBeVisible();
    await expect(move.getByText(new RegExp(`/join/${token}$`))).toBeAttached();
    await expect(page.getByLabel("E-mail")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Opret/ })).toHaveCount(0);
  });

  test("the gate cannot install from in here, so it only shows the link to copy into Safari", async ({ page, loginAs }) => {
    const { anna } = await squad();
    await loginAs(anna);
    await page.goto("/oversigt");
    await expect(page.getByText("Kopiér linket, og sæt det ind i Safari:")).toBeVisible();
    await expect(page.getByRole("button", { name: "Kopiér link" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Åbn i Safari" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Hent appen" })).toHaveCount(0);
  });
});

test.describe("in Firefox on an iPhone", () => {
  test.use({ installedApp: false, userAgent: FIREFOX_IPHONE });

  test("the login page says to use Safari, with the link to copy and no button that cannot work", async ({ page }) => {
    await page.goto("/login");
    const note = page.getByRole("note");
    await expect(note).toContainText("Åbn siden i Safari for at hente appen.");
    await expect(note.getByRole("button", { name: "Kopiér link" })).toBeVisible();
    await expect(note.getByText(/\/login$/)).toBeAttached();
    await expect(page.getByRole("link", { name: "Åbn i Safari" })).toHaveCount(0);
    await expect(page.getByLabel("E-mail")).toBeVisible();
  });
});

test.describe("in Messenger on Android", () => {
  test.use({ installedApp: false, userAgent: MESSENGER_ANDROID });

  test("the login page has no form, only the way to Chrome", async ({ page }) => {
    await page.goto("/login");
    const move = page.getByRole("region", { name: "Åbn i Chrome" });
    await expect(move).toContainText("Appen kan ikke hentes inde i Messenger");
    await expect(move.getByRole("link", { name: "Åbn i Chrome" })).toHaveAttribute(
      "href",
      /^intent:\/\/[^/]+\/login#Intent;scheme=http;package=com\.android\.chrome;/,
    );
    await expect(page.getByLabel("E-mail")).toHaveCount(0);
  });

  test("an invitation link has no form, only the way to Chrome", async ({ page }) => {
    const token = await invitation();
    await page.goto(`/join/${token}`);
    await expect(page.getByRole("region", { name: "Åbn i Chrome" }).getByRole("link", { name: "Åbn i Chrome" })).toHaveAttribute(
      "href",
      new RegExp(`^intent://[^/]+/join/${token}#Intent;`),
    );
    await expect(page.getByRole("button", { name: /Opret/ })).toHaveCount(0);
  });
});

test.describe("in Samsung Internet", () => {
  test.use({ installedApp: false, userAgent: SAMSUNG });

  test("the login page suggests Chrome but lets them log in here", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel("E-mail")).toBeVisible();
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
    await expect(page.getByRole("button", { name: "Fortsæt uden appen →" })).toHaveCount(0);
    await page.getByRole("link", { name: "Fortsæt til holdet, Anna →" }).click();
    await expect(page).toHaveURL(/\/oversigt$/);
  });
});
