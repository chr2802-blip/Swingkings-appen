import type { NotificationCategory, PushLevel } from "@prisma/client";

/**
 * What the notification center's settings offer: first how much pushes on this team —
 * everything, only being tagged, or nothing (`PUSH_LEVELS`) — and under "Alt" one switch
 * per category, which turns that push off. The center shows everything whatever they say —
 * so nobody misses a fine because they muted it. Kept apart from `notifications.ts` so the
 * browser can import it.
 */
export const PUSH_LEVELS: { value: PushLevel; label: string; hint: string }[] = [
  { value: "ALL", label: "Alt", hint: "Du vælger selv nedenfor, hvad der giver en notifikation." },
  { value: "MENTIONS", label: "Kun når jeg er tagget", hint: "Når nogen nævner dig i et opslag eller en kommentar, eller svarer dig." },
  { value: "NONE", label: "Ingenting", hint: "Ingen notifikationer på telefonen." },
];

export const PUSH_CATEGORIES: { value: Exclude<NotificationCategory, "TEAM">; label: string; hint: string }[] = [
  { value: "MENTIONS", label: "Når jeg er tagget", hint: "Når nogen nævner dig i et opslag eller en kommentar, eller svarer dig." },
  { value: "FINES", label: "Bøder", hint: "Når du får en bøde, og når dine bøder er markeret betalt." },
  { value: "CHALLENGES", label: "Udfordringer", hint: "Når en udfordring venter på dig, og når den er godkendt." },
  { value: "TASKS", label: "Opgaver", hint: "Nye opgaver, og svar når du giver en opgave videre." },
  { value: "REMINDERS", label: "Påmindelser", hint: "Når en af dine opgaver snart skal være klaret." },
  { value: "ACTIVITIES", label: "Aktiviteter", hint: "Når en kamp eller træning bliver flyttet." },
  { value: "FEED", label: "Feed", hint: "Nye opslag og afstemninger." },
  { value: "COMMENTS", label: "Kommentarer", hint: "Kommentarer på dine opslag og på aktiviteter." },
  { value: "CHAT", label: "Chat", hint: "Nye beskeder i holdets chat. De står ikke under klokken." },
];

/** What no switch turns off, said under the switches. */
export const ALWAYS_SENT =
  "Beskeder fra en admin, ny sæson, betaling af bøder og spørgsmål om at overtage en opgave får du altid.";

const MUTABLE = new Set<string>(PUSH_CATEGORIES.map((c) => c.value));

/**
 * The categories muted, from the settings form: every switch is a checkbox named `on`,
 * so what is not ticked is muted. Null when the form names a category there is none of.
 */
export function mutedFromForm(formData: FormData): NotificationCategory[] | null {
  const on = formData.getAll("on").map(String);
  if (on.some((value) => !MUTABLE.has(value))) return null;
  return PUSH_CATEGORIES.map((c) => c.value).filter((value) => !on.includes(value));
}

const LEVELS = new Set<string>(PUSH_LEVELS.map((l) => l.value));

/** The level chosen in the settings form (`level`), or null when it names none there is. */
export function levelFromForm(formData: FormData): PushLevel | null {
  const level = String(formData.get("level") ?? "");
  return LEVELS.has(level) ? (level as PushLevel) : null;
}

/**
 * Whether a notice in `category` reaches the phone of somebody who chose `level` and muted
 * `muted`. TEAM and `always` notices push whatever they chose.
 */
export function pushes(category: NotificationCategory, muted: readonly NotificationCategory[], always = false, level: PushLevel = "ALL") {
  if (always || category === "TEAM") return true;
  if (level === "NONE") return false;
  if (level === "MENTIONS") return category === "MENTIONS";
  return !muted.includes(category);
}

/** The bell's count: "99+" past that. */
export function bellLabel(count: number) {
  return count > 99 ? "99+" : String(count);
}

/** Whether a notification opens outside the app (MobilePay, a club's page) rather than in it. */
export function opensOutside(url: string) {
  return /^https?:\/\//i.test(url);
}
