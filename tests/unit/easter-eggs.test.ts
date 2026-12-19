import { describe, expect, it } from "vitest";
import { chatEffect, nightBeforeMatch } from "@/lib/easter-eggs";
import { mostLosses } from "@/lib/challenges";

// Copenhagen is UTC+1 in winter: 00:30 there is 23:30 UTC the evening before.
const at = (iso: string) => new Date(iso);
const match = { startsAt: at("2026-12-20T13:00:00Z"), opponent: "Hvidovre" }; // 14:00 in Copenhagen

describe("nightBeforeMatch", () => {
  it("finds the match later the same day, opened after midnight", () => {
    expect(nightBeforeMatch(at("2026-12-19T23:30:00Z"), [match])).toBe(match); // 00:30
    expect(nightBeforeMatch(at("2026-12-20T04:59:00Z"), [match])).toBe(match); // 05:59
  });

  it("says nothing in the evening before midnight, nor from six in the morning", () => {
    expect(nightBeforeMatch(at("2026-12-19T22:30:00Z"), [match])).toBeNull(); // 23:30 the day before
    expect(nightBeforeMatch(at("2026-12-20T05:00:00Z"), [match])).toBeNull(); // 06:00
  });

  it("says nothing on a night with no match that day, or after it has started", () => {
    expect(nightBeforeMatch(at("2026-12-18T23:30:00Z"), [match])).toBeNull(); // the night before the day before
    expect(nightBeforeMatch(at("2026-12-19T23:30:00Z"), [])).toBeNull();
  });

  it("takes the first of the day's matches", () => {
    const early = { startsAt: at("2026-12-20T09:00:00Z"), opponent: "B93" };
    expect(nightBeforeMatch(at("2026-12-19T23:30:00Z"), [match, early])).toBe(early);
  });
});

describe("chatEffect", () => {
  it("rains on the words, in any case and among others", () => {
    expect(chatEffect("SEJR i dag!!")).toContain("🏆");
    expect(chatEffect("Vi tager 3 point")).toContain("🏆");
    expect(chatEffect("Hvem tager øl med?")).toContain("🍺");
    expect(chatEffect("Træningen er aflyst")).toContain("😴");
    expect(chatEffect("Sikke et mål")).toContain("⚽");
  });

  it("only rains on the whole word", () => {
    expect(chatEffect("Jeg skal følge med")).toBeNull();
    expect(chatEffect("Ny målmand søges")).toBeNull();
    expect(chatEffect("Hej alle sammen")).toBeNull();
    expect(chatEffect("")).toBeNull();
  });
});

describe("mostLosses", () => {
  it("gives the tabertrøje to whoever lost the most, shared on a tie", () => {
    expect(mostLosses(["bo", "anna", "bo"])).toEqual({ userIds: ["bo"], losses: 2 });
    expect(mostLosses(["bo", "anna"])).toEqual({ userIds: ["anna", "bo"], losses: 1 });
  });

  it("gives it to nobody before anybody has lost", () => {
    expect(mostLosses([])).toEqual({ userIds: [], losses: 0 });
  });
});
