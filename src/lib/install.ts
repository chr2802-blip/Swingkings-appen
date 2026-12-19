/**
 * Which "add Swingkings to the home screen" guide a phone needs, read from its user agent.
 * Pure, so the server can pick the guide for the first paint and the tests can pin it
 * down; the browser refines it with `maxTouchPoints`, since an iPad asks for the
 * desktop site and calls itself a Mac.
 *
 * - `android-*`: Chrome and its cousins offer a real install prompt (`beforeinstallprompt`);
 *   the guide is only for when they do not.
 * - `ios-*`: there is no prompt on an iPhone. Safari, Chrome and the others all reach
 *   "Føj til hjemmeskærm" through their share sheet, each from a different spot.
 * - `in-app`: Facebook, Instagram, Messenger, Snapchat… open links in a web view that cannot
 *   install anything; the guide is to open the page in the phone's real browser.
 */

export type Guide =
  | "ios-safari"
  | "ios-chrome"
  | "ios-other"
  | "android-chrome"
  | "android-samsung"
  | "android-firefox"
  | "android-other"
  | "in-app"
  | "desktop";

const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|MessengerForiOS|Snapchat|TikTok|musical_ly|Bytedance|LinkedInApp|Line\/|GSA\/|Twitter|Pinterest/i;

function isIos(ua: string, maxTouchPoints = 0) {
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
}

export function guideFor(ua: string, maxTouchPoints = 0): Guide {
  const ios = isIos(ua, maxTouchPoints);
  const android = /Android/i.test(ua);
  if (!ios && !android) return "desktop";
  // An Android web view says "; wv)"; it cannot install either.
  if (IN_APP.test(ua) || (android && /; wv\)/.test(ua))) return "in-app";
  if (ios) {
    if (/CriOS/i.test(ua)) return "ios-chrome";
    if (/FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|Brave/i.test(ua)) return "ios-other";
    return /Safari/i.test(ua) ? "ios-safari" : "in-app";
  }
  if (/SamsungBrowser/i.test(ua)) return "android-samsung";
  if (/Firefox/i.test(ua)) return "android-firefox";
  if (/Chrome/i.test(ua) && !/EdgA|OPR|YaBrowser|MiuiBrowser|HuaweiBrowser/i.test(ua)) return "android-chrome";
  return "android-other";
}

/**
 * How Safari on an iPhone looks, for the steps of its guide. iOS 26 redrew it: the share
 * button sits behind "…" beside the address field, and "Åbn som webapp" is asked. Read
 * from Safari's own version (`Version/26`), since iOS 26 freezes the system's version in
 * the user agent at 18. Without one, the newest look: most phones are up to date.
 */
export type IosSafariLook = "ios-26" | "ios-18";

export function iosSafariLook(ua: string): IosSafariLook {
  const version = /Version\/(\d+)/.exec(ua);
  return version && Number(version[1]) < 26 ? "ios-18" : "ios-26";
}

/**
 * The iPhone's status bar style for the installed app, read when it is added to the Home
 * Screen. On a dark frame iOS 18 and older want "black-translucent": the page runs under the
 * clock, over our own header, and the clock goes white. From iOS 26 that style gets a haze
 * drawn over it that no page can take away, so the tag is left out (undefined) and iOS paints
 * the status bar in the app's own colour (`themeColor`). A light frame never needs it.
 */
export function statusBarStyle(darkFrame: boolean, ua: string): "black-translucent" | undefined {
  return darkFrame && iosSafariLook(ua) === "ios-18" ? "black-translucent" : undefined;
}

export function isPhone(guide: Guide) {
  return guide !== "desktop";
}

export function isIosGuide(guide: Guide) {
  return guide.startsWith("ios-");
}


/** The browser a phone should install Swingkings from: Safari on an iPhone, Chrome on Android. */
export type RightBrowser = "safari" | "chrome";

/**
 * Which browser to send this phone to, or null when it is already in it (or is no phone).
 * Facebook, Messenger, Samsung Internet… all go to the phone's own. Chrome on an iPhone
 * installs as well as Safari does, so it may stay.
 */
export function rightBrowserFor(ua: string, maxTouchPoints = 0): RightBrowser | null {
  const guide = guideFor(ua, maxTouchPoints);
  if (guide === "desktop" || guide === "ios-safari" || guide === "ios-chrome" || guide === "android-chrome") return null;
  return isIos(ua, maxTouchPoints) ? "safari" : "chrome";
}

/**
 * Where Swingkings cannot be used at all, so the login and invitation pages show only the
 * way out: inside another app (Messenger, Facebook, Instagram…), which cannot install
 * anything. Elsewhere in the wrong browser (Samsung Internet, Firefox) a notice suggests
 * the move but lets them on.
 */
export function mustMoveFrom(ua: string, maxTouchPoints = 0): RightBrowser | null {
  return guideFor(ua, maxTouchPoints) === "in-app" ? rightBrowserFor(ua, maxTouchPoints) : null;
}

/** The app a link was opened inside, by name, for "Du er inde i Messenger". */
export function inAppName(ua: string): string | null {
  if (/MessengerForiOS|Orca-Android|Messenger/i.test(ua)) return "Messenger";
  if (/Instagram/i.test(ua)) return "Instagram";
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return "Facebook";
  return null;
}

/**
 * A link that opens `url` in that browser. An iPhone (iOS 17 and later) opens
 * `x-safari-https://` in Safari from any app; Android opens an `intent://` in Chrome, and
 * where Chrome is missing the fallback opens the page right here again.
 */
export function openInHref(url: string, browser: RightBrowser) {
  const { protocol, host, pathname, search } = new URL(url);
  const scheme = protocol.replace(":", "");
  if (browser === "safari") return `x-safari-${scheme}://${host}${pathname}${search}`;
  return `intent://${host}${pathname}${search}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
}

/**
 * Run before anything is painted (in `CAPTURE_INSTALL_PROMPT`): a phone that has not opened
 * Swingkings from the home screen gets `data-needs-app` on <html>, and the app's frame is
 * swapped for the "Hent appen" gate by CSS (`.app-shell` / `.app-gate` in globals.css) —
 * the server cannot tell, so nothing of the app flashes by first. A computer is let in.
 * Kept in step with `isIos` by `tests/unit/install.test.ts`.
 */
export const NEEDS_APP_SCRIPT = `
(function () {
  var ua = navigator.userAgent;
  var phone = /iPhone|iPad|iPod|Android/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  var standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    navigator.standalone === true;
  if (phone && !standalone) document.documentElement.setAttribute("data-needs-app", "");
})();`;

/**
 * Run inline in the root layout, before React: the gate's mark (above), Chrome's `beforeinstallprompt` is kept on
 * `window.__installPrompt` for the "Hent appen" button (`src/lib/install-client.ts`), and
 * the service worker is registered on every page so the app is installable from the first
 * visit, not only once notifications are turned on.
 */
export const CAPTURE_INSTALL_PROMPT = `${NEEDS_APP_SCRIPT}
window.addEventListener("beforeinstallprompt", function (e) {
  e.preventDefault();
  window.__installPrompt = e;
  window.dispatchEvent(new Event("swingkings:install"));
});
window.addEventListener("appinstalled", function () {
  window.__installPrompt = null;
  try { localStorage.setItem("swingkings:installed", "1"); } catch (_) {}
  window.dispatchEvent(new Event("swingkings:install"));
});
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () {}); });
}`;
