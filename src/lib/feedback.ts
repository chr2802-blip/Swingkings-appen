import { after } from "next/server";
import type { FeedbackKind } from "@prisma/client";
import { prisma } from "./prisma";
import { notify } from "./notifications";
import { sendPushToUsers } from "./push";

/**
 * Feedback and bug reports, from "Feedback eller fejl" in every page's "+", for the super
 * admin. They cross teams on purpose — one list for the whole installation under /admin —
 * so this module reads and writes them with `prisma` directly.
 */

export const KIND_LABEL: Record<FeedbackKind, string> = { BUG: "Fejl", IDEA: "Feedback" };

/** Ceilings on the absurd: a stack trace is long, a page's address is not. */
export const MAX_FEEDBACK = 4_000;
export const MAX_ERROR_TEXT = 8_000;
export const MAX_PATH = 500;
export const MAX_USER_AGENT = 400;

/** Cut to `max` characters, or null when nothing is left. */
export function clip(text: string | null | undefined, max: number): string | null {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return null;
  return trimmed.length > max ? trimmed.slice(0, max - 1) + "…" : trimmed;
}

/** A page's address inside the app: a path, never a full address somewhere else. */
export function cleanPath(path: string) {
  const trimmed = path.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "/";
  return trimmed.slice(0, MAX_PATH);
}

/** The first line of the message, short enough for a push. */
export function feedbackSummary(message: string, max = 120) {
  const line = message.trim().split(/\r?\n/)[0] ?? "";
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
}

/**
 * Tells the super admin that feedback has come. Their bell is per team, so the notice
 * goes on the first team they are on; on no team they have no bell, and are pushed only.
 * Never told of their own.
 */
export async function tellSuperAdmin(feedback: { id: string; kind: FeedbackKind; message: string; authorId: string; authorName: string }) {
  const admin = await prisma.user.findFirst({
    where: { role: "SUPER_ADMIN" },
    select: { id: true, memberships: { orderBy: [{ createdAt: "asc" }, { teamId: "asc" }], take: 1, select: { teamId: true } } },
  });
  if (!admin || admin.id === feedback.authorId) return;
  const notice = {
    category: "TEAM" as const,
    title: `${KIND_LABEL[feedback.kind]} fra ${feedback.authorName}`,
    body: feedbackSummary(feedback.message),
    url: "/admin/feedback",
    tag: "feedback",
    feedbackId: feedback.id,
  };
  const teamId = admin.memberships[0]?.teamId;
  if (teamId) {
    await notify(teamId, [admin.id], feedback.authorId, notice);
    return;
  }
  // No team, so no notification center to write a row in: the push is all there is.
  if (!process.env.VAPID_PRIVATE_KEY) return;
  after(() =>
    sendPushToUsers([admin.id], { title: notice.title, body: notice.body, url: notice.url, tag: notice.tag }).catch((error) =>
      console.error(JSON.stringify({ event: "push_failed", error: String(error) })),
    ),
  );
}

/** Everything sent, newest first, the unhandled before the handled. */
export function allFeedback() {
  return prisma.feedback.findMany({
    orderBy: [{ handledAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
    take: 200,
    select: {
      id: true,
      kind: true,
      message: true,
      errorText: true,
      path: true,
      userAgent: true,
      handledAt: true,
      createdAt: true,
      author: { select: { name: true, email: true } },
      team: { select: { name: true } },
    },
  });
}

/** How many wait on the super admin. */
export function openFeedbackCount() {
  return prisma.feedback.count({ where: { handledAt: null } });
}
