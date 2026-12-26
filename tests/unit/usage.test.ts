import { describe, expect, it } from "vitest";
import { countVisits, dayKey } from "@/lib/usage";

describe("dayKey", () => {
  it("is the day on the team's clock, not the server's", () => {
    expect(dayKey(new Date("2027-01-10T23:30:00Z"))).toBe("2027-01-11");
  });

  it("steps back one day at a time over the change to summer time", () => {
    // Clocks go forward on 28 March 2027.
    const now = new Date("2027-03-28T22:30:00Z"); // 00:30 on the 29th
    expect([0, 1, 2].map((back) => dayKey(now, back))).toEqual(["2027-03-29", "2027-03-28", "2027-03-27"]);
  });
});

describe("countVisits", () => {
  it("keeps somebody who has left in the chart, but out of today's members", () => {
    const now = new Date("2027-03-10T12:00:00Z");
    const counted = countVisits(
      [{ userId: "gone", teamId: "t", day: "2027-03-10" }],
      [{ userId: "anna", teamId: "t", push: false }],
      [{ id: "t", name: "Hold" }],
      now,
    );
    expect(counted).toMatchObject({ people: 1, today: 0, week: 0 });
    expect(counted.days.at(-1)).toEqual({ day: "2027-03-10", active: 1 });
  });
});
