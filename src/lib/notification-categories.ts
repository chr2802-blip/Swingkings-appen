import type { NotificationCategory } from "@prisma/client";

/**
 * What the notification center's settings offer: one switch, for the chat. Everything
 * else pushes — being given a job, being tagged, a new post, and the rest — and the center
 * shows everything. Being tagged in the chat pushes even with the chat turned off. Kept
 * apart from `notifications.ts` so the browser can import it.
 */
export const PUSH_CATEGORIES: { value: "CHAT"; label: string; hint: string }[] = [
  { value: "CHAT", label: "Chat", hint: "Nye beskeder i holdets chat. Bliver du tagget, får du den altid." },
];

/** What always comes, said above the switch. */
export const ALWAYS_SENT =
  "Du får altid besked, når du får en opgave, når nogen tagger dig, og når der kommer nye opslag — og om bøder, udfordringer og beskeder fra en admin.";

const MUTABLE = new Set<string>(PUSH_CATEGORIES.map((c) => c.value));

/**
 * What is muted, from the settings form: the switch is a checkbox named `on`, so the chat
 * is muted when it is not ticked. Null when the form names something that cannot be muted.
 */
export function mutedFromForm(formData: FormData): NotificationCategory[] | null {
  const on = formData.getAll("on").map(String);
  if (on.some((value) => !MUTABLE.has(value))) return null;
  return PUSH_CATEGORIES.map((c) => c.value).filter((value) => !on.includes(value));
}

/**
 * Whether a notice in `category` reaches the phone of somebody who muted `muted`. Only
 * what can be muted (the chat) is ever held back; a notice is never in it, so this is the
 * guard should one ever be.
 */
export function pushes(category: NotificationCategory, muted: readonly NotificationCategory[], always = false) {
  return always || !MUTABLE.has(category) || !muted.includes(category);
}

/** The bell's count: "99+" past that. */
export function bellLabel(count: number) {
  return count > 99 ? "99+" : String(count);
}

/** Whether a notification opens outside the app (MobilePay, a club's page) rather than in it. */
export function opensOutside(url: string) {
  return /^https?:\/\//i.test(url);
}
