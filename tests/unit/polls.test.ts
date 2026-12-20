import { describe, expect, it } from "vitest";
import { MAX_POLL_OPTIONS, SHORT_ANSWER, answerParts, answersInTwoColumns, checkVote, cleanOptions, isOpen, planPollAnswers, resultsHidden, tally } from "@/lib/polls";
import { pollView } from "@/lib/feed";

const now = new Date("2026-11-05T12:00:00Z");
const base = { closedAt: null, closesAt: null, anonymous: false, multipleChoice: false, optionIds: ["a", "b", "c"] };

describe("polls", () => {
  it("keeps a result hidden only while it was made hidden and has not been shown", () => {
    expect(resultsHidden({ hideResults: false, resultsShownAt: null })).toBe(false);
    expect(resultsHidden({ hideResults: true, resultsShownAt: null })).toBe(true);
    expect(resultsHidden({ hideResults: true, resultsShownAt: now })).toBe(false);
  });

  it("is open until closed or past its closing time", () => {
    expect(isOpen({ closedAt: null, closesAt: null }, now)).toBe(true);
    expect(isOpen({ closedAt: null, closesAt: new Date("2026-11-05T11:59:00Z") }, now)).toBe(false);
    expect(isOpen({ closedAt: new Date("2026-11-01"), closesAt: null }, now)).toBe(false);
  });

  it("takes one answer in a single-choice poll, several in a multiple-choice one", () => {
    expect(checkVote(base, ["a"], false, now)).toEqual({ ok: true, optionIds: ["a"] });
    expect(checkVote(base, ["a", "b"], false, now)).toMatchObject({ ok: false });
    expect(checkVote({ ...base, multipleChoice: true }, ["a", "b", "a"], false, now)).toEqual({ ok: true, optionIds: ["a", "b"] });
    expect(checkVote(base, [], false, now)).toMatchObject({ ok: false });
    expect(checkVote(base, ["x"], false, now)).toMatchObject({ ok: false });
  });

  it("lets an open poll be re-voted but an anonymous one only once", () => {
    expect(checkVote(base, ["b"], true, now)).toMatchObject({ ok: true });
    expect(checkVote({ ...base, anonymous: true }, ["b"], true, now)).toMatchObject({ ok: false });
  });

  it("refuses a vote in a closed poll", () => {
    expect(checkVote({ ...base, closedAt: now }, ["a"], false, now)).toMatchObject({ ok: false });
  });

  it("counts shares of ballots and marks the leaders", () => {
    expect(tally(["a", "b", "c"], [{ optionId: "a" }, { optionId: "b" }, { optionId: "a" }], 3)).toEqual([
      { optionId: "a", votes: 2, share: 2 / 3, leading: true },
      { optionId: "b", votes: 1, share: 1 / 3, leading: false },
      { optionId: "c", votes: 0, share: 0, leading: false },
    ]);
    expect(tally(["a"], [], 0)[0]).toMatchObject({ leading: false, share: 0 });
    // An anonymous poll's counts, one per answer.
    expect(tally(["a", "b"], [{ optionId: "a", count: 3 }, { optionId: "b", count: 1 }], 4).map((t) => [t.votes, t.leading])).toEqual([
      [3, true],
      [1, false],
    ]);
  });

  it("cleans typed answers", () => {
    expect(cleanOptions([" Fredag ", "", "fredag", "Lørdag"])).toEqual(["Fredag", "Lørdag"]);
  });
});

describe("pollView", () => {
  const person = (id: string) => ({ id, name: id.toUpperCase(), photoId: null });
  const row = (anonymous: boolean) => ({
    id: "p",
    question: "Kampens spiller",
    anonymous,
    multipleChoice: false,
    closesAt: null,
    closedAt: null,
    hideResults: false,
    resultsShownAt: null,
    match: null,
    options: [
      // An anonymous poll keeps a count per answer, and no vote rows.
      { id: "a", text: "Anna", playerId: "anna", player: { photoId: null }, anonymousVotes: anonymous ? 2 : 0 },
      { id: "b", text: "Bo", playerId: "bo", player: { photoId: null }, anonymousVotes: 0 },
    ],
    votes: anonymous
      ? []
      : [
          { optionId: "a", voterId: "carl", voter: person("carl") },
          { optionId: "a", voterId: "dan", voter: person("dan") },
        ],
    ballots: [{ userId: "carl" }, { userId: "dan" }],
  });

  it("names the voters of an open poll once the viewer has voted", () => {
    const view = pollView(row(false), "anna", { id: "carl", canAdminister: false }, now);
    expect(view.options[0]).toMatchObject({ votes: 2, leading: true });
    expect(view.options[0]!.voters.map((v) => v.id)).toEqual(["carl", "dan"]);
    expect(view.myChoices).toEqual(["a"]);
  });

  it("never names anybody in an anonymous poll", () => {
    const view = pollView(row(true), "anna", { id: "carl", canAdminister: true }, now);
    expect(view.hasVoted).toBe(true);
    expect(view.options[0]).toMatchObject({ votes: 2, voters: [] });
    expect(view.myChoices).toEqual([]);
    expect(JSON.stringify(view)).not.toMatch(/carl|dan/);
  });

  it("hides results from somebody who has not voted while the poll is open", () => {
    const view = pollView(row(false), "anna", { id: "erik", canAdminister: false }, now);
    expect(view.options.every((o) => o.votes === 0 && o.voters.length === 0)).toBe(true);
    expect(view.ballots).toBe(2);
  });
});

describe("answerParts", () => {
  it("takes the title from before the first dash and capitalises the explanation", () => {
    expect(answerParts("Kridtbanden - hjælp et par gange med at kridte op")).toEqual({
      title: "Kridtbanden",
      detail: "Hjælp et par gange med at kridte op",
    });
    expect(answerParts("Grillmester – sørg for grill - og pølser")).toEqual({ title: "Grillmester", detail: "Sørg for grill - og pølser" });
    expect(answerParts("Festudvalg — øl")).toEqual({ title: "Festudvalg", detail: "Øl" });
  });

  it("leaves an answer with no spaced dash whole", () => {
    expect(answerParts("Ja")).toEqual({ title: "Ja", detail: null });
    expect(answerParts("Hans-Christian")).toEqual({ title: "Hans-Christian", detail: null });
    expect(answerParts("U-17 holdet")).toEqual({ title: "U-17 holdet", detail: null });
    expect(answerParts("- kun forklaring")).toEqual({ title: "- kun forklaring", detail: null });
    expect(answerParts("Kun titel -")).toEqual({ title: "Kun titel -", detail: null });
  });
});

describe("answersInTwoColumns", () => {
  const days = ["Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag"];

  it("puts more than four short answers side by side", () => {
    expect(answersInTwoColumns(days)).toBe(true);
    expect(answersInTwoColumns(days.slice(0, 4))).toBe(false);
  });

  it("gives a long answer, or one with an explanation, the whole width", () => {
    expect(answersInTwoColumns([...days, "x".repeat(SHORT_ANSWER + 1)])).toBe(false);
    expect(answersInTwoColumns([...days, "Grill - pølser"])).toBe(false);
  });
});

describe("planPollAnswers", () => {
  const typed = [
    { id: "a", text: "Fredag", isPlayer: false },
    { id: "b", text: "Lørdag", isPlayer: false },
  ];

  it("rewords, reorders, adds and takes off while nobody has voted", () => {
    expect(
      planPollAnswers(typed, [{ id: "b", text: " Lørdag aften " }, { id: null, text: "Søndag" }, { id: null, text: "  " }], false),
    ).toEqual({
      ok: true,
      renames: [{ id: "b", text: "Lørdag aften", position: 0 }],
      removes: ["a"],
      adds: [{ text: "Søndag", position: 1 }],
    });
    // An emptied answer is one taken off.
    expect(planPollAnswers(typed, [{ id: "a", text: "" }, { id: "b", text: "Lørdag" }, { id: null, text: "Søndag" }], false)).toMatchObject({
      ok: true,
      removes: ["a"],
    });
  });

  it("only rewords and adds once somebody has voted", () => {
    expect(planPollAnswers(typed, [{ id: "a", text: "Fredag kl. 20" }, { id: "b", text: "Lørdag" }, { id: null, text: "Søndag" }], true)).toEqual({
      ok: true,
      renames: [
        { id: "a", text: "Fredag kl. 20", position: 0 },
        { id: "b", text: "Lørdag", position: 1 },
      ],
      removes: [],
      adds: [{ text: "Søndag", position: 2 }],
    });
    expect(planPollAnswers(typed, [{ id: "a", text: "Fredag" }, { id: null, text: "Søndag" }], true)).toEqual({
      ok: false,
      error: "Der er stemt, så svar kan ikke fjernes – kun rettes og tilføjes.",
    });
  });

  it("refuses too few, too many, the same answer twice and an answer that is not the poll's", () => {
    expect(planPollAnswers(typed, [{ id: "a", text: "Fredag" }], false)).toEqual({ ok: false, error: "En afstemning skal have mindst to svarmuligheder." });
    const many = Array.from({ length: MAX_POLL_OPTIONS - 1 }, (_, i) => ({ id: null, text: `Svar ${i}` }));
    expect(planPollAnswers(typed, [...typed, ...many], false)).toEqual({ ok: false, error: `Højst ${MAX_POLL_OPTIONS} svarmuligheder.` });
    expect(planPollAnswers(typed, [...typed, { id: null, text: "fredag" }], false)).toEqual({ ok: false, error: "To svar er ens." });
    expect(planPollAnswers(typed, [{ id: "x", text: "Fredag" }, { id: "b", text: "Lørdag" }], false)).toEqual({ ok: false, error: "Svaret findes ikke." });
    expect(planPollAnswers(typed, [{ id: "a", text: "Fredag" }, { id: "a", text: "Lørdag" }], false)).toEqual({ ok: false, error: "Svaret findes ikke." });
  });

  it("leaves a player from the roster as it is, first, and counts it", () => {
    const withPlayers = [{ id: "p", text: "Anna", isPlayer: true }, ...typed];
    expect(planPollAnswers(withPlayers, [{ id: "p", text: "Hacket" }, ...typed], false)).toEqual({ ok: false, error: "Svaret findes ikke." });
    expect(planPollAnswers(withPlayers, [{ id: null, text: "anna" }, ...typed], false)).toEqual({ ok: false, error: "To svar er ens." });
    expect(planPollAnswers(withPlayers, [{ id: "b", text: "Lørdag" }], false)).toEqual({
      ok: true,
      renames: [{ id: "b", text: "Lørdag", position: 1 }],
      removes: ["a"],
      adds: [],
    });
  });
});
