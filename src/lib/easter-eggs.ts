import { readInZone } from "./time";

/**
 * Small jokes that do nothing else. Pure, so the tests decide when they show, not a clock or
 * a chat partner.
 */

/** Until when, after midnight, it still counts as the night before (on the team's clock). */
export const NIGHT_ENDS_HOUR = 6;

/**
 * The match a late night on the front page is told about: one that starts later the same
 * day (Copenhagen), opened between midnight and `NIGHT_ENDS_HOUR`. Null otherwise.
 */
export function nightBeforeMatch<M extends { startsAt: Date }>(now: Date, matches: M[]): M | null {
  if (Number(readInZone(now, "H")) >= NIGHT_ENDS_HOUR) return null;
  const today = readInZone(now, "yyyy-MM-dd");
  return (
    matches
      .filter((m) => m.startsAt > now && readInZone(m.startsAt, "yyyy-MM-dd") === today)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0] ?? null
  );
}

/** A word in the chat that rains something down the screen, and what. */
const CHAT_EFFECTS: { words: RegExp; rain: string[] }[] = [
  { words: /sejr|vandt|vinder|3 point|tre point/, rain: ["🎉", "🏆", "🥳", "⚽"] },
  { words: /mål|kasse|scoret?/, rain: ["⚽", "🥅"] },
  { words: /øl|øller|bajer|bajere|pils/, rain: ["🍺", "🍻"] },
  { words: /aflyst/, rain: ["😴", "🛋️", "📺"] },
];

/**
 * What a chat message rains down, if anything: the first effect one of whose words stands in
 * it as a whole word ("øl", not "følge"; "mål", not "målmand").
 */
export function chatEffect(body: string): string[] | null {
  const text = body.toLowerCase();
  for (const { words, rain } of CHAT_EFFECTS) {
    if (new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.source})(?![\\p{L}\\p{N}])`, "u").test(text)) return rain;
  }
  return null;
}
