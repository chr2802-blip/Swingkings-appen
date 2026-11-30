import { describe, expect, it } from "vitest";
import { PUSH_CATEGORIES, PUSH_LEVELS, bellLabel, levelFromForm, mutedFromForm, opensOutside, pushes } from "@/lib/notification-categories";

const form = (on: string[]) => {
  const data = new FormData();
  for (const value of on) data.append("on", value);
  return data;
};

describe("the notification settings", () => {
  it("offer every category but TEAM, which cannot be turned off", () => {
    expect(PUSH_CATEGORIES.map((c) => c.value)).toEqual(["MENTIONS", "FINES", "CHALLENGES", "TASKS", "REMINDERS", "ACTIVITIES", "FEED", "COMMENTS", "CHAT"]);
  });

  it("mute what is not ticked", () => {
    expect(mutedFromForm(form(PUSH_CATEGORIES.map((c) => c.value)))).toEqual([]);
    expect(mutedFromForm(form(["FINES", "CHAT"]))).toEqual(["MENTIONS", "CHALLENGES", "TASKS", "REMINDERS", "ACTIVITIES", "FEED", "COMMENTS"]);
    expect(mutedFromForm(form([]))).toHaveLength(PUSH_CATEGORIES.length);
  });

  it("refuse a category there is none of, or one that cannot be muted", () => {
    expect(mutedFromForm(form(["FINES", "SPAM"]))).toBeNull();
    expect(mutedFromForm(form(["TEAM"]))).toBeNull();
  });

  it("offer three levels: everything, only being tagged, nothing", () => {
    expect(PUSH_LEVELS.map((l) => [l.value, l.label])).toEqual([
      ["ALL", "Alt"],
      ["MENTIONS", "Kun når jeg er tagget"],
      ["NONE", "Ingenting"],
    ]);
  });

  it("read the level chosen, and refuse one there is none of", () => {
    const level = (value?: string) => {
      const data = new FormData();
      if (value !== undefined) data.set("level", value);
      return levelFromForm(data);
    };
    expect(level("ALL")).toBe("ALL");
    expect(level("MENTIONS")).toBe("MENTIONS");
    expect(level("NONE")).toBe("NONE");
    expect(level("SOME")).toBeNull();
    expect(level()).toBeNull();
  });
});

describe("pushes", () => {
  it("leaves out a muted category, but never TEAM or what waits on the person", () => {
    expect(pushes("FEED", [])).toBe(true);
    expect(pushes("FEED", ["FEED"])).toBe(false);
    expect(pushes("FINES", ["FINES"], true)).toBe(true);
    expect(pushes("TEAM", ["FEED", "FINES"])).toBe(true);
  });

  it("pushes only being tagged at MENTIONS, and nothing at NONE — but TEAM and what waits on the person always", () => {
    expect(pushes("MENTIONS", [], false, "MENTIONS")).toBe(true);
    expect(pushes("FEED", [], false, "MENTIONS")).toBe(false);
    expect(pushes("COMMENTS", [], false, "MENTIONS")).toBe(false);
    expect(pushes("MENTIONS", [], false, "NONE")).toBe(false);
    expect(pushes("FINES", [], false, "NONE")).toBe(false);
    expect(pushes("TEAM", [], false, "NONE")).toBe(true);
    expect(pushes("TASKS", [], true, "NONE")).toBe(true);
    expect(pushes("TASKS", [], true, "MENTIONS")).toBe(true);
    // At ALL, being tagged is a category like any other: it can be muted.
    expect(pushes("MENTIONS", ["MENTIONS"], false, "ALL")).toBe(false);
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
