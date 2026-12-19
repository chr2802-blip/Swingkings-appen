import { describe, expect, it } from "vitest";
import { guideFor, inAppName, iosSafariLook, isPhone, mustMoveFrom, NEEDS_APP_SCRIPT, openInHref, rightBrowserFor, statusBarStyle } from "@/lib/install";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  iphoneSafari26:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
  iphoneSafari16:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 16_7_10 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.119 Mobile/15E148 Safari/604.1",
  iphoneFirefox:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/141.0 Mobile/15E148 Safari/605.1.15",
  iphoneFacebook:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/520.0.0.38.101;FBBV/1;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS]",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 390.0.0.28.85",
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
  androidSamsung:
    "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0",
  iphoneMessenger:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/480.0.0.40.109;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS]",
  androidFacebook:
    "Mozilla/5.0 (Linux; Android 14; SM-S921B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.63 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/520.0.0.53.109;]",
  androidMessenger:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.63 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/480.0.0.40.109;]",
  androidWebView:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
};

describe("guideFor", () => {
  it("knows the iPhone's browsers apart", () => {
    expect(guideFor(UA.iphoneSafari)).toBe("ios-safari");
    expect(guideFor(UA.iphoneChrome)).toBe("ios-chrome");
    expect(guideFor(UA.iphoneFirefox)).toBe("ios-other");
  });

  it("sends people in Facebook and Instagram out to a real browser", () => {
    expect(guideFor(UA.iphoneFacebook)).toBe("in-app");
    expect(guideFor(UA.iphoneInstagram)).toBe("in-app");
    expect(guideFor(UA.androidWebView)).toBe("in-app");
  });

  it("takes an iPad asking for the desktop site for an iPad once it is touched", () => {
    expect(guideFor(UA.ipadDesktopMode)).toBe("desktop");
    expect(guideFor(UA.ipadDesktopMode, 5)).toBe("ios-safari");
  });

  it("knows Android's browsers apart", () => {
    expect(guideFor(UA.androidChrome)).toBe("android-chrome");
    expect(guideFor(UA.androidSamsung)).toBe("android-samsung");
    expect(guideFor(UA.androidFirefox)).toBe("android-firefox");
  });

  it("leaves a computer alone", () => {
    expect(guideFor(UA.macChrome)).toBe("desktop");
    expect(guideFor("")).toBe("desktop");
  });
});

describe("rightBrowserFor", () => {
  it("sends an iPhone to Safari from other browsers and apps, but not from Chrome", () => {
    expect(rightBrowserFor(UA.iphoneSafari)).toBeNull();
    expect(rightBrowserFor(UA.iphoneChrome)).toBeNull();
    for (const ua of [UA.iphoneFirefox, UA.iphoneFacebook, UA.iphoneInstagram]) {
      expect(rightBrowserFor(ua)).toBe("safari");
    }
    expect(rightBrowserFor(UA.ipadDesktopMode, 5)).toBeNull();
  });

  it("sends an Android phone to Chrome from every other browser and app", () => {
    expect(rightBrowserFor(UA.androidChrome)).toBeNull();
    for (const ua of [UA.androidSamsung, UA.androidFirefox, UA.androidWebView]) {
      expect(rightBrowserFor(ua)).toBe("chrome");
    }
  });

  it("sends a computer nowhere", () => {
    expect(rightBrowserFor(UA.macChrome)).toBeNull();
    expect(rightBrowserFor("")).toBeNull();
  });
});

describe("iosSafariLook", () => {
  it("reads Safari's own version, since iOS 26 says it is 18 in the system's", () => {
    expect(iosSafariLook(UA.iphoneSafari26)).toBe("ios-26");
    expect(iosSafariLook(UA.iphoneSafari)).toBe("ios-18");
    expect(iosSafariLook(UA.iphoneSafari16)).toBe("ios-18");
  });

  it("takes the newest look when Safari names no version", () => {
    expect(iosSafariLook(UA.iphoneFacebook)).toBe("ios-26");
    expect(iosSafariLook("")).toBe("ios-26");
  });
});

describe("statusBarStyle", () => {
  it("lets the page run under a white clock on a dark frame on iOS 18 and older", () => {
    expect(statusBarStyle(true, UA.iphoneSafari)).toBe("black-translucent");
    expect(statusBarStyle(true, UA.iphoneSafari16)).toBe("black-translucent");
  });

  it("leaves the style out from iOS 26, whose haze over it no page can remove", () => {
    expect(statusBarStyle(true, UA.iphoneSafari26)).toBeUndefined();
    expect(statusBarStyle(true, "")).toBeUndefined();
  });

  it("never asks for it on a light frame", () => {
    expect(statusBarStyle(false, UA.iphoneSafari)).toBeUndefined();
  });
});

describe("mustMoveFrom", () => {
  it("lets nobody stay inside Messenger, Facebook or Instagram", () => {
    for (const ua of [UA.iphoneFacebook, UA.iphoneMessenger, UA.iphoneInstagram]) expect(mustMoveFrom(ua), ua).toBe("safari");
    for (const ua of [UA.androidFacebook, UA.androidMessenger, UA.androidWebView]) expect(mustMoveFrom(ua), ua).toBe("chrome");
  });

  it("lets Chrome on an iPhone stay: it installs as well as Safari", () => {
    expect(mustMoveFrom(UA.iphoneChrome)).toBeNull();
  });

  it("lets the right browser, the other browsers that can install, and a computer stay", () => {
    for (const ua of [UA.iphoneSafari, UA.androidChrome, UA.iphoneFirefox, UA.androidSamsung, UA.androidFirefox, UA.macChrome, ""]) {
      expect(mustMoveFrom(ua), ua).toBeNull();
    }
  });
});

describe("inAppName", () => {
  it("names the app a link was opened in", () => {
    expect(inAppName(UA.iphoneMessenger)).toBe("Messenger");
    expect(inAppName(UA.androidMessenger)).toBe("Messenger");
    expect(inAppName(UA.iphoneFacebook)).toBe("Facebook");
    expect(inAppName(UA.androidFacebook)).toBe("Facebook");
    expect(inAppName(UA.iphoneInstagram)).toBe("Instagram");
    expect(inAppName(UA.androidWebView)).toBeNull();
    expect(inAppName(UA.iphoneChrome)).toBeNull();
  });
});

describe("openInHref", () => {
  it("opens the same page in Safari", () => {
    expect(openInHref("https://swingkings.dk/join/abc?x=1", "safari")).toBe("x-safari-https://swingkings.dk/join/abc?x=1");
    expect(openInHref("http://localhost:3000/login", "safari")).toBe("x-safari-http://localhost:3000/login");
  });

  it("opens the same page in Chrome, falling back to the page itself", () => {
    expect(openInHref("https://swingkings.dk/join/abc", "chrome")).toBe(
      "intent://swingkings.dk/join/abc#Intent;scheme=https;package=com.android.chrome;" +
        "S.browser_fallback_url=https%3A%2F%2Fswingkings.dk%2Fjoin%2Fabc;end",
    );
  });
});

describe("NEEDS_APP_SCRIPT", () => {
  /** Runs the script as the browser would, and says whether it marked the page for the gate. */
  function marks(ua: string, { maxTouchPoints = 0, standalone = false, iosStandalone = false } = {}) {
    const attributes: Record<string, string> = {};
    const window = { matchMedia: (query: string) => ({ matches: standalone && query.includes("standalone") }) };
    const navigator = { userAgent: ua, maxTouchPoints, standalone: iosStandalone };
    const document = { documentElement: { setAttribute: (name: string, value: string) => (attributes[name] = value) } };
    new Function("window", "navigator", "document", NEEDS_APP_SCRIPT)(window, navigator, document);
    return "data-needs-app" in attributes;
  }

  it("marks every phone in a browser, and only phones, as guideFor sees them", () => {
    for (const ua of Object.values(UA)) {
      expect(marks(ua), ua).toBe(isPhone(guideFor(ua)));
      expect(marks(ua, { maxTouchPoints: 5 }), ua).toBe(isPhone(guideFor(ua, 5)));
    }
  });

  it("lets the app in once it is opened from the home screen", () => {
    expect(marks(UA.androidChrome, { standalone: true })).toBe(false);
    expect(marks(UA.iphoneSafari, { iosStandalone: true })).toBe(false);
    expect(marks(UA.iphoneSafari)).toBe(true);
  });
});
