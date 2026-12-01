import { describe, expect, it } from "vitest";
import { isApplePush, isKnownPushService } from "@/lib/push";

describe("isKnownPushService", () => {
  it("takes the push services browsers subscribe with", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://web.push.apple.com/QAbc",
      "https://api.push.apple.com/x",
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://wns2-db5p.notify.windows.com/w/?token=x",
      "https://FCM.googleapis.com/fcm/send/abc",
    ]) {
      expect(isKnownPushService(endpoint), endpoint).toBe(true);
    }
  });

  it("refuses everything else, however it is dressed", () => {
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:444/fcm/send/abc",
      "https://x:y@fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com.evil.dk/x",
      "https://push.apple.com.evil.dk/x",
      "https://evilpush.apple.com/x",
      "https://notify.windows.com.evil.dk/x",
      "https://push.services.mozilla.com/x",
      "https://8.8.8.8/push",
      "https://169.254.169.254/latest",
      "ikke en url",
    ]) {
      expect(isKnownPushService(endpoint), endpoint).toBe(false);
    }
  });

  it("still tells Apple's apart", () => {
    expect(isApplePush("https://web.push.apple.com/x")).toBe(true);
    expect(isApplePush("https://fcm.googleapis.com/x")).toBe(false);
  });
});
