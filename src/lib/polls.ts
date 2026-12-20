/**
 * Polls on the feed. Pure, so the rules are tested without a database.
 *
 * - A poll is open while nobody has closed it and its closing time (if any) has not passed.
 * - Single choice takes exactly one option; multiple choice one or more.
 * - An anonymous poll takes one ballot per person and it is final — the votes carry no
 *   voter, so there is nothing to change. An open poll can be re-voted until it closes.
 * - Results are shown to somebody who has voted, and to everybody once the poll closes,
 *   so the first votes do not steer the rest.
 * - A poll made with its result hidden shows it to nobody — the maker and the admins
 *   included — open or closed, until the maker or an admin shows it by hand. Then the
 *   rule above holds again.
 */

/** At most this many answers, and this many pictures on one post. */
export const MAX_POLL_OPTIONS = 30;
export const MAX_POST_PHOTOS = 10;

export type PollState = { closedAt: Date | null; closesAt: Date | null };

export function isOpen(poll: PollState, now: Date = new Date()) {
  return poll.closedAt === null && (poll.closesAt === null || poll.closesAt > now);
}

/** Whether the result is still kept from everybody. */
export function resultsHidden(poll: { hideResults: boolean; resultsShownAt: Date | null }) {
  return poll.hideResults && poll.resultsShownAt === null;
}

export type VoteCheck = { ok: true; optionIds: string[] } | { ok: false; error: string };

/** Whether a ballot is one this poll can take now. */
export function checkVote(
  poll: PollState & { anonymous: boolean; multipleChoice: boolean; optionIds: string[] },
  chosen: string[],
  hasVoted: boolean,
  now: Date = new Date(),
): VoteCheck {
  if (!isOpen(poll, now)) return { ok: false, error: "Afstemningen er lukket." };
  if (poll.anonymous && hasVoted) return { ok: false, error: "Du har allerede stemt. En anonym stemme kan ikke ændres." };
  const unique = [...new Set(chosen)];
  if (unique.length === 0) return { ok: false, error: "Vælg et svar." };
  if (unique.some((id) => !poll.optionIds.includes(id))) return { ok: false, error: "Svaret findes ikke." };
  if (!poll.multipleChoice && unique.length > 1) return { ok: false, error: "Du kan kun vælge ét svar." };
  return { ok: true, optionIds: unique };
}

export type Tally = { optionId: string; votes: number; share: number; leading: boolean };

/**
 * Votes per option, each as a share of the ballots cast (so multiple-choice shares can
 * add up past 100 %), and which options lead. Nobody leads a poll with no votes. A vote is
 * one row of a poll with names on, or an anonymous poll's count for an answer (`count`).
 */
export function tally(optionIds: string[], votes: { optionId: string; count?: number }[], ballots: number): Tally[] {
  const counts = new Map(optionIds.map((id) => [id, 0]));
  for (const vote of votes) counts.set(vote.optionId, (counts.get(vote.optionId) ?? 0) + (vote.count ?? 1));
  const top = Math.max(0, ...counts.values());
  return optionIds.map((optionId) => {
    const n = counts.get(optionId) ?? 0;
    return { optionId, votes: n, share: ballots > 0 ? n / ballots : 0, leading: top > 0 && n === top };
  });
}

/** Cleans the typed answers: trimmed, blanks dropped, duplicates (ignoring case) dropped. */
export function cleanOptions(raw: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const text of raw.map((t) => t.trim()).filter(Boolean)) {
    const key = text.toLocaleLowerCase("da");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text.slice(0, 200));
  }
  return result;
}

/**
 * An answer written "Titel - forklaring" is shown as a title with its explanation under it:
 * everything before the first dash with a space on each side (-, – or —) is the title, the
 * rest the explanation, its first letter made a capital. An answer with no such dash, or with
 * nothing on one side of it, is all title.
 */
export function answerParts(text: string): { title: string; detail: string | null } {
  const match = /^(.+?)\s+[-–—]\s+(.+)$/.exec(text.trim());
  if (!match) return { title: text.trim(), detail: null };
  const detail = match[2].trim();
  return { title: match[1].trim(), detail: detail.charAt(0).toLocaleUpperCase("da") + detail.slice(1) };
}

/** Longest answer that still fits half the width of a phone without breaking a word. */
export const SHORT_ANSWER = 14;

/**
 * Two columns only when there are more than four answers and every one is short, with no
 * explanation: ugedage side by side, while a long answer keeps the whole width and no word
 * is split over two lines.
 */
export function answersInTwoColumns(texts: string[]): boolean {
  return texts.length > 4 && texts.every((text) => text.trim().length <= SHORT_ANSWER && !answerParts(text).detail);
}

export type PollAnswerRow = { id: string; text: string; isPlayer: boolean };
export type PollAnswerPlan =
  | { ok: true; renames: { id: string; text: string; position: number }[]; removes: string[]; adds: { text: string; position: number }[] }
  | { ok: false; error: string };

/**
 * What editing an open poll's answers does. `submitted` is the typed answers in the order
 * shown, each with the id of the answer it was (`null` for one added). A player on the
 * roster as an answer is not typed and stays as it is, first. A typed answer left out — or
 * emptied — is taken off, but only while nobody has voted (`anyVotes`): after that the
 * answers can be reworded and added to, never taken away, so no vote is lost and nobody
 * learns which answers have votes. The rest is as when the poll was made: at least two
 * answers, at most `MAX_POLL_OPTIONS`, none the same as another.
 */
export function planPollAnswers(
  existing: PollAnswerRow[],
  submitted: { id: string | null; text: string }[],
  anyVotes: boolean,
): PollAnswerPlan {
  const typed = new Map(existing.filter((o) => !o.isPlayer).map((o) => [o.id, o]));
  const players = existing.filter((o) => o.isPlayer);
  const seen = new Set<string>();
  const kept: { id: string | null; text: string }[] = [];
  for (const row of submitted) {
    const text = row.text.trim().slice(0, 200);
    if (row.id !== null) {
      if (!typed.has(row.id) || seen.has(row.id)) return { ok: false, error: "Svaret findes ikke." };
      seen.add(row.id);
    }
    if (text) kept.push({ id: row.id, text });
  }
  const removes = [...typed.keys()].filter((id) => !kept.some((row) => row.id === id));
  if (removes.length > 0 && anyVotes) return { ok: false, error: "Der er stemt, så svar kan ikke fjernes – kun rettes og tilføjes." };
  const all = [...players.map((p) => p.text), ...kept.map((row) => row.text)];
  if (all.length < 2) return { ok: false, error: "En afstemning skal have mindst to svarmuligheder." };
  if (all.length > MAX_POLL_OPTIONS) return { ok: false, error: `Højst ${MAX_POLL_OPTIONS} svarmuligheder.` };
  if (new Set(all.map((t) => t.toLocaleLowerCase("da"))).size !== all.length) return { ok: false, error: "To svar er ens." };
  const renames: { id: string; text: string; position: number }[] = [];
  const adds: { text: string; position: number }[] = [];
  kept.forEach((row, index) => {
    const position = players.length + index;
    if (row.id === null) adds.push({ text: row.text, position });
    else renames.push({ id: row.id, text: row.text, position });
  });
  return { ok: true, renames, removes, adds };
}
