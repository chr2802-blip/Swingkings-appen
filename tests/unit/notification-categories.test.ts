import { describe, expect, it } from "vitest";
import { PUSH_CATEGORIES, bellLabel, mutedFromForm, opensOutside, pushes } from "@/lib/notification-categories";

const form = (on: string[]) => {
  const data = new FormData();
  for (const value of on) data.append("on", value);
  return data;
};

describe("the notification settings", () => {
  it("offer one switch, the chat's: everything else always pushes", () => {
    expect(PUSH_CATEGORIES.map((c) => c.value)).toEqual(["CHAT"]);
  });

  it("mute the chat when it is not ticked", () => {
    expect(mutedFromForm(form(["CHAT"]))).toEqual([]);
    expect(mutedFromForm(form([]))).toEqual(["CHAT"]);
  });

  it("refuse anything else, which cannot be muted", () => {
    expect(mutedFromForm(form(["CHAT", "SPAM"]))).toBeNull();
    expect(mutedFromForm(form(["FEED"]))).toBeNull();
    expect(mutedFromForm(form(["MENTIONS"]))).toBeNull();
    expect(mutedFromForm(form(["TEAM"]))).toBeNull();
  });
});

describe("pushes", () => {
  it("holds back only a muted chat — a job, a tag, a new post and the rest always push", () => {
    expect(pushes("CHAT", ["CHAT"])).toBe(false);
    expect(pushes("CHAT", [])).toBe(true);
    for (const category of ["TASKS", "MENTIONS", "FEED", "FINES", "COMMENTS", "TEAM"] as const) {
      // Even a category muted before only the chat could be.
      expect(pushes(category, [category, "CHAT"])).toBe(true);
    }
    expect(pushes("CHAT", ["CHAT"], true)).toBe(true);
  });
});

describe("the bell", () => {
  it("counts up to 99, then says 99+", () => {
    expect(bellLabel(1)).toBe("1");
    expect(bellLabel(99)).toBe("99");
    expect(bellLabel(100)).toBe("99+");
  });

  it("knows a notification that opens outside the app", () => {
    expect(opensOutside("https://qr.mobilepay.dk/box/x/pay-in")).toBe(true);
    expect(opensOutside("/boder")).toBe(false);
    expect(opensOutside("/oversigt#feed")).toBe(false);
  });
});
