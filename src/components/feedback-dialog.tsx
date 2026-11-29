"use client";

import { useEffect, useState } from "react";
import { Modal, ModalBody, ModalFooter } from "@/components/modal";
import { MenuTrigger } from "@/components/action-menu";
import { Button, Field, Select, Textarea } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import { describeError, forgetError, lastError, rememberError } from "@/lib/caught-error";
import { sendFeedback } from "@/app/actions/feedback";

/**
 * "Feedback eller fejl", the last row of every page's "+" (and a button on the error page):
 * what happened, and an error message the app caught or one the person pastes. The page it
 * is sent from goes with it. Read by the super admin under /admin → Feedback.
 */
export function FeedbackDialog({ error, trigger = "Feedback eller fejl" }: { error?: string; trigger?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <MenuTrigger variant={error ? "secondary" : "primary"} icon="💬" onClick={() => setOpen(true)}>
        {trigger}
      </MenuTrigger>
      <Modal open={open} onClose={() => setOpen(false)} title="Feedback eller fejl">
        {open && <FeedbackForm error={error} onClose={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

function FeedbackForm({ error, onClose }: { error?: string; onClose: () => void }) {
  const { state, pending, handleSubmit } = useFormAction(sendFeedback, { onSuccess: () => forgetError() });
  // Read once, as the sheet opens: the page it was opened on, and what went wrong there.
  const [opened] = useState(() => {
    const caught = lastError();
    const path = window.location.pathname + window.location.search;
    return { path, errorText: error ?? (caught ? caught.text : "") };
  });

  if (state?.ok) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <ModalBody>
          <p role="status" className="text-center text-base">
            <span aria-hidden className="mb-2 block text-4xl">
              🙏
            </span>
            Tak! Det er sendt, og bliver læst.
          </p>
        </ModalBody>
        <ModalFooter>
          <Button type="button" onClick={onClose} className="w-full sm:w-auto">
            Færdig
          </Button>
        </ModalFooter>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <ModalBody className="space-y-4">
        <p className="text-sm text-slate-600">
          Appen er i test. Fortæl, hvad der ikke virker, eller hvad der kunne være bedre — siden, du står på, sendes med.
        </p>
        <Field label="Hvad drejer det sig om?" htmlFor="feedback-kind">
          <Select id="feedback-kind" name="kind" defaultValue={opened.errorText ? "BUG" : "IDEA"} required>
            <option value="BUG">Fejl – noget virker ikke</option>
            <option value="IDEA">Idé, ros eller ris</option>
          </Select>
        </Field>
        <Field label="Hvad skete der?" htmlFor="feedback-message">
          <Textarea
            id="feedback-message"
            name="message"
            rows={5}
            required
            maxLength={4000}
            placeholder="Fx: Jeg trykkede på Giv bøde, og så skete der ingenting."
          />
        </Field>
        <Field
          label="Fejlmeddelelse (valgfri)"
          htmlFor="feedback-error"
          hint={opened.errorText ? "Appen fangede denne fejl. Slet den, hvis den ikke har med sagen at gøre." : "Sæt en fejlmeddelelse ind, hvis du fik en."}
        >
          <Textarea id="feedback-error" name="errorText" rows={3} defaultValue={opened.errorText} className="font-mono text-xs" />
        </Field>
        <input type="hidden" name="path" value={opened.path} />
      </ModalBody>
      <ModalFooter>
        {state?.ok === false && (
          <p role="alert" className="mb-3 text-sm text-red-600">
            {state.error}
          </p>
        )}
        <div className="flex gap-2 sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} className="flex-1 sm:flex-none">
            Annuller
          </Button>
          <Button type="submit" disabled={pending} aria-busy={pending} className="flex-1 sm:flex-none">
            {pending ? "Sender…" : "Send"}
          </Button>
        </div>
      </ModalFooter>
    </form>
  );
}

/** Keeps the last uncaught error in this browser, for the feedback sheet to offer. */
export function ErrorCatcher() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => rememberError(describeError(event.error ?? event.message), location.pathname);
    const onRejection = (event: PromiseRejectionEvent) => rememberError(describeError(event.reason), location.pathname);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
