"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isKnownPushService, sendPushToUsers } from "@/lib/push";
import { takeAttempt } from "@/lib/rate-limit";

/**
 * A push endpoint is issued by the browser's push service and is only known to the
 * device holding it, so possession of the endpoint is what identifies the device.
 *
 * Registering therefore claims the endpoint for whoever is signed in: on a shared
 * family tablet the subscription legitimately moves to the person now using it.
 * Removing is different — there is no case for deleting a subscription that is not
 * yours, so that is scoped to the caller.
 *
 * **The endpoint is a URL this server will POST to**, whenever something happens on the
 * team, and it arrives as an argument anybody signed in can send. So it is held to the push
 * services browsers actually use (`isKnownPushService`) and the keys to what a browser hands
 * out. Anything else is not saved — and one already saved is dropped when it would be sent
 * to (`sendPushToUsers`): a URL pointing back into the server's own network would otherwise
 * have the reminder job knocking on it daily.
 */
/** Phones, tablets and laptops somebody may be notified on. */
const MAX_SUBSCRIPTIONS_PER_USER = 10;

const subscriptionSchema = z.object({
  endpoint: z.string().max(2048).url(),
  keys: z.object({
    // base64url: a 65-byte P-256 key and a 16-byte secret, with room to spare.
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{40,200}=*$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{8,100}=*$/),
  }),
});

export async function saveSubscription(raw: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}): Promise<boolean> {
  const user = await requireUser();
  const parsed = subscriptionSchema.safeParse(raw);
  if (!parsed.success || !isKnownPushService(parsed.data.endpoint)) return false;
  const subscription = parsed.data;

  // A device or two per person is what there is; past that, the oldest make room, so one
  // account cannot have the server posting to thousands of addresses on every message.
  const mine = await prisma.pushSubscription.findMany({
    where: { userId: user.id, endpoint: { not: subscription.endpoint } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
    skip: MAX_SUBSCRIPTIONS_PER_USER - 1,
  });
  if (mine.length > 0) await prisma.pushSubscription.deleteMany({ where: { id: { in: mine.map((row) => row.id) } } });

  await prisma.pushSubscription.upsert({
    where: { endpoint: subscription.endpoint },
    update: { userId: user.id, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
    create: {
      userId: user.id,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
  });
  return true;
}

/**
 * Called by the log-out button before the session ends (`LogoutButton`): a device signed
 * out of an account stops hearing about that account's team.
 */
export async function removeSubscription(endpoint: string) {
  const user = await requireUser();
  if (typeof endpoint !== "string" || !endpoint) return;

  // Scoped to the caller: without this, any signed-in account could switch off
  // another person's notifications by passing their endpoint.
  await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: user.id } });
}

/** How many devices heard it, or null when too many were sent just now (`push-test`). */
export async function sendTestPush(): Promise<number | null> {
  const user = await requireUser();
  const limit = await takeAttempt("push-test", user.id);
  if (!limit.allowed) return null;
  const delivered = await sendPushToUsers([user.id], {
    title: "Swingkings",
    body: "Notifikationer virker. Ses på banen!",
    url: "/oversigt",
  });
  return delivered;
}
