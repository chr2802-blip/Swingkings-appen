/**
 * Tagging a teammate in a post, a comment or the chat: "@Bo" or "@Anna Hansen", written
 * into the words themselves — or "@alle", the whole team. Nothing extra is stored — who
 * is tagged is read from the words against the team's roster, both when the words are
 * saved (to notify them) and when they are shown (to make the name a link). A name only
 * counts whole: "@Bob" does not tag Bo, "@allesammen" is nobody.
 */

export type MentionMember = { userId: string; name: string };

/** A tagged name (`userId`), the whole team (`everyone`), or plain words. */
export type MentionSegment = { text: string; userId?: string; everyone?: true };

/** What is written to tag the whole team. */
export const EVERYONE = "alle";

/** At most this many names are offered while typing. */
export const MAX_SUGGESTIONS = 5;

const WORD = /[\p{L}\p{N}]/u;

/** Whether `name` follows the "@" whose rest is `rest`, as a whole word. */
function names(rest: string, name: string) {
  if (!name || !rest.startsWith(name)) return false;
  const next = rest.charAt(name.length);
  return !next || !WORD.test(next);
}

/**
 * The longest teammate whose name follows the "@" at `at`, as a whole word — or the whole
 * team, for "@alle", unless a teammate's longer name begins with it ("@Alle Hansen").
 */
function memberAt(body: string, at: number, members: MentionMember[]): MentionMember | "everyone" | null {
  const rest = body.slice(at + 1).toLocaleLowerCase("da");
  let best: MentionMember | null = null;
  for (const member of members) {
    if (!names(rest, member.name.trim().toLocaleLowerCase("da"))) continue;
    if (!best || member.name.trim().length > best.name.trim().length) best = member;
  }
  if (names(rest, EVERYONE) && (!best || best.name.trim().length <= EVERYONE.length)) return "everyone";
  return best;
}

/** An "@" starts a tag only at the beginning or after a space or punctuation, not in "a@b". */
function startsTag(body: string, at: number) {
  return body[at] === "@" && (at === 0 || !WORD.test(body.charAt(at - 1)));
}

/** The words cut into plain text and tagged names, in order. */
export function mentionSegments(body: string, members: MentionMember[]): MentionSegment[] {
  const segments: MentionSegment[] = [];
  let plain = 0;
  for (let at = 0; at < body.length; at++) {
    if (!startsTag(body, at)) continue;
    const member = memberAt(body, at, members);
    if (!member) continue;
    const end = at + 1 + (member === "everyone" ? EVERYONE.length : member.name.trim().length);
    if (at > plain) segments.push({ text: body.slice(plain, at) });
    segments.push(member === "everyone" ? { text: body.slice(at, end), everyone: true } : { text: body.slice(at, end), userId: member.userId });
    plain = end;
    at = end - 1;
  }
  if (plain < body.length) segments.push({ text: body.slice(plain) });
  return segments;
}

/**
 * Everybody tagged in the words, each once, in the order they are first named — and with
 * "@alle", everybody on the roster after them.
 */
export function mentionedIds(body: string, members: MentionMember[]): string[] {
  const segments = mentionSegments(body, members);
  const ids = segments.flatMap((s) => (s.userId ? [s.userId] : []));
  if (segments.some((s) => s.everyone)) ids.push(...members.map((m) => m.userId));
  return [...new Set(ids)];
}

/** Whether "@alle" is offered for what is being typed after the "@". */
export function offersEveryone(query: string) {
  return EVERYONE.startsWith(query.toLocaleLowerCase("da"));
}

/**
 * The tag being typed just before the caret: where its "@" is and what follows it.
 * Names have spaces, so the query may too, but not a line break or a second "@".
 */
export function activeMention(value: string, caret: number): { start: number; query: string } | null {
  const before = value.slice(0, caret);
  const start = before.lastIndexOf("@");
  if (start < 0 || !startsTag(value, start)) return null;
  const query = before.slice(start + 1);
  if (query.length > 40 || /[\n@]/.test(query) || query.startsWith(" ")) return null;
  return { start, query };
}

/** Teammates whose name, or a word of it, begins with the query; best matches first. */
export function suggestMembers<M extends MentionMember>(query: string, members: M[], excludeId?: string): M[] {
  // Not trimmed: "Anna " still offers "Anna Hansen" but no longer the "Anna" just chosen.
  const q = query.toLocaleLowerCase("da");
  const scored = members
    .filter((m) => m.userId !== excludeId)
    .map((m) => {
      const name = m.name.toLocaleLowerCase("da");
      const score = name.startsWith(q) ? 0 : name.split(/\s+/).some((word) => word.startsWith(q)) ? 1 : -1;
      return { m, score };
    })
    .filter((s) => s.score >= 0);
  scored.sort((a, b) => a.score - b.score || a.m.name.localeCompare(b.m.name, "da"));
  return scored.slice(0, MAX_SUGGESTIONS).map((s) => s.m);
}

/** The words with the tag being typed replaced by the chosen name, and where the caret goes. */
export function insertMention(value: string, start: number, caret: number, name: string): { value: string; caret: number } {
  const after = value.slice(caret);
  const inserted = `@${name.trim()}${after.startsWith(" ") ? "" : " "}`;
  return { value: value.slice(0, start) + inserted + after, caret: start + inserted.length + (after.startsWith(" ") ? 1 : 0) };
}

/**
 * The words in the box once it answers `to` instead of `from`: an answer starts with its
 * writer tagged ("@Anna "), which can be deleted like any word. The tag for whoever was
 * answered before goes; what was typed after it stays. `to` null: no longer an answer.
 */
export function withReplyTag(value: string, from: string | null, to: string | null): string {
  let rest = value;
  if (from && rest.startsWith(`@${from} `)) rest = rest.slice(from.length + 2);
  if (!to || rest.startsWith(`@${to} `)) return rest;
  return `@${to} ${rest}`;
}
