"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin, requireUser } from "@/lib/auth";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { field, readForm } from "@/lib/form";
import { takeAttempt } from "@/lib/rate-limit";
import { MAX_ERROR_TEXT, MAX_FEEDBACK, MAX_USER_AGENT, cleanPath, clip, tellSuperAdmin } from "@/lib/feedback";

const feedbackForm = z.object({
  kind: z.enum(["BUG", "IDEA"], { error: "Vælg, om det er en fejl eller feedback." }),
  message: z
    .string({ error: "Skriv, hvad der skete." })
    .trim()
    .min(1, "Skriv, hvad der skete.")
    .max(MAX_FEEDBACK),
  // A caught error can be a long stack: cut, never refused.
  errorText: z.string().optional(),
  path: z.string().optional(),
});

/**
 * "Feedback eller fejl" from anybody signed in, on any page: what happened, perhaps an
 * error message, and the page it was sent from. The browser comes from the request, and
 * the team on screen is kept for context. The super admin is told.
 */
export async function sendFeedback(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = readForm(feedbackForm, formData);
  if (!parsed.ok) return fail(parsed.error);
  const limit = await takeAttempt("feedback", user.id);
  if (!limit.allowed) return fail(`Du har sendt meget på kort tid. Prøv igen om ${limit.retryAfterMinutes} min.`);

  const { kind, message, errorText, path } = parsed.fields;
  const userAgent = (await headers()).get("user-agent");
  // Across teams on purpose: the super admin's list, not a team's.
  // eslint-disable-next-line no-restricted-syntax -- feedback is the super admin's, across teams
  const feedback = await prisma.feedback.create({
    data: {
      kind,
      message,
      errorText: clip(errorText, MAX_ERROR_TEXT),
      path: cleanPath(path ?? "/"),
      userAgent: clip(userAgent, MAX_USER_AGENT),
      authorId: user.id,
      // The team on screen, if they are on it: a visiting super admin is not.
      teamId: user.teams.some((team) => team.id === user.teamId) ? user.teamId : null,
    },
    select: { id: true },
  });
  await tellSuperAdmin({ id: feedback.id, kind, message, authorId: user.id, authorName: user.name });
  revalidatePath("/admin", "layout");
  return ok("Tak! Det er sendt.");
}

/** The super admin marks feedback dealt with, or opens it again. */
export async function setFeedbackHandled(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireSuperAdmin();
  const handled = field(formData, "handled") === "true";
  // eslint-disable-next-line no-restricted-syntax -- feedback is the super admin's, across teams
  const { count } = await prisma.feedback.updateMany({
    where: { id: field(formData, "id") },
    data: { handledAt: handled ? new Date() : null },
  });
  if (count === 0) return fail("Den findes ikke længere.");
  revalidatePath("/admin", "layout");
  return ok(handled ? "Markeret som klaret." : "Åbnet igen.");
}

/** The super admin deletes feedback; its notification goes with it. */
export async function deleteFeedback(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireSuperAdmin();
  // eslint-disable-next-line no-restricted-syntax -- feedback is the super admin's, across teams
  await prisma.feedback.deleteMany({ where: { id: field(formData, "id") } });
  revalidatePath("/admin", "layout");
  return ok();
}
