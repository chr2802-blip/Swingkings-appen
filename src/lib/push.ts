import { sendNotification, setVapidDetails } from "web-push";
import { prisma } from "./prisma";

let configured = false;

/**
 * How long one push service may take to accept a message. web-push sets no limit of its
 * own, so a push service that stopped answering held the reminder job — which sends to
 * every due task's assignees in one run — until the platform killed it, and the rows
 * saying who had been told were never written.
 */
export const PUSH_TIMEOUT_MS = 10_000;

/** Hands the VAPID keys to web-push once; false when push is not set up here. */
export function configurePush() {
  if (configured) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT ?? "mailto:admin@example.com";
  if (!publicKey || !privateKey) return false;
  setVapidDetails(subject, publicKey, privateKey);
  configured = true;
  return true;
}

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  /** A notification with the same tag replaces the one before it rather than stacking. */
  tag?: string;
  /** Stays on screen until it is dealt with, where the platform honours it. */
  requireInteraction?: boolean;
  /**
   * Replaces the notification with the same tag without a sound or a buzz. Safari on
   * iPhone cannot do that — it would buzz every time — so Apple's devices are left out.
   */
  quiet?: boolean;
  /** The notification center's row, marked read when the push is opened (`public/sw.js`). */
  notificationId?: string;
};

/** The same push to several people, on every device of theirs. */
export async function sendPushToUsers(userIds: string[], payload: PushPayload) {
  return sendPushes([...new Set(userIds)].map((userId) => ({ userId, payload })));
}

/**
 * Each person their own push, on every device of theirs — with one look-up of the devices
 * however many there are (the daily job's reminders, a notice to the whole team).
 * Returns how many devices took one.
 */
export async function sendPushes(messages: { userId: string; payload: PushPayload }[]) {
  if (!configurePush() || messages.length === 0) return 0;

  const all = await prisma.pushSubscription.findMany({ where: { userId: { in: [...new Set(messages.map((m) => m.userId))] } } });
  // Saved before only the push services were allowed, or written by hand: never posted to,
  // and forgotten.
  const unknown = all.filter((sub) => !isKnownPushService(sub.endpoint));
  if (unknown.length > 0) await prisma.pushSubscription.deleteMany({ where: { id: { in: unknown.map((sub) => sub.id) } } });
  const devices = new Map<string, typeof all>();
  for (const sub of all) {
    if (!isKnownPushService(sub.endpoint)) continue;
    devices.set(sub.userId, [...(devices.get(sub.userId) ?? []), sub]);
  }

  const gone = new Set<string>();
  let delivered = 0;
  await Promise.all(
    messages.flatMap(({ userId, payload }) =>
      (devices.get(userId) ?? [])
        .filter((sub) => !payload.quiet || !isApplePush(sub.endpoint))
        .map(async (sub) => {
          try {
            await sendNotification(
              { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              JSON.stringify(payload),
              { timeout: PUSH_TIMEOUT_MS },
            );
            delivered++;
          } catch (error) {
            const statusCode = (error as { statusCode?: number }).statusCode;
            if (statusCode === 404 || statusCode === 410) gone.add(sub.id);
          }
        }),
    ),
  );
  if (gone.size > 0) await prisma.pushSubscription.deleteMany({ where: { id: { in: [...gone] } } }).catch(() => {});

  return delivered;
}

/**
 * The push services browsers subscribe with: Google's (Chrome, Edge on Android, Samsung
 * Internet, Opera), Apple's, Mozilla's and Microsoft's. A push endpoint is a URL this server
 * POSTs to, sent by the browser, so anything else is not a push service and is never saved
 * or sent to — not an address of the server's own network, not anybody's web server.
 */
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com"];
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

export function isKnownPushService(endpoint: string) {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return false;
    const host = url.hostname.toLowerCase();
    return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

/** Safari's push service, which shows every push as a new alert. */
export function isApplePush(endpoint: string) {
  try {
    const host = new URL(endpoint).hostname;
    return host === "push.apple.com" || host.endsWith(".push.apple.com");
  } catch {
    return false;
  }
}
