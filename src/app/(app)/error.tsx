"use client";

import { isNotAllowed } from "@/lib/not-allowed";
import { useEffect } from "react";
import { describeError, rememberError } from "@/lib/caught-error";
import { Button, ButtonLink, EmptyState } from "@/components/ui";
import { FeedbackDialog } from "@/components/feedback-dialog";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const notAllowed = isNotAllowed(error);
  // Offered by "Feedback eller fejl" in the "+" too, for a while.
  useEffect(() => {
    if (!notAllowed) rememberError(describeError(error), location.pathname);
  }, [error, notAllowed]);
  if (notAllowed) {
    return (
      <EmptyState icon="🚫">
        <p className="mb-4">Det her hører til et andet hold, eller du har ikke lov til det.</p>
        <ButtonLink href="/oversigt" variant="secondary">
          Til oversigten
        </ButtonLink>
      </EmptyState>
    );
  }
  return (
    <EmptyState icon="🤕">
      <p className="mb-4">Noget gik galt – bolden røg over hegnet. Prøv igen.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={reset}>Prøv igen</Button>
        <FeedbackDialog trigger="Meld fejlen" error={describeError(error)} />
      </div>
    </EmptyState>
  );
}
