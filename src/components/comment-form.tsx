"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFormAction } from "@/components/use-form-action";
import { MentionList, useMentionPicker, type MentionMember } from "@/components/mention-picker";
import type { ActionResult } from "@/lib/action-result";
import { withReplyTag } from "@/lib/mentions";

/** Who is being answered, when the comment is an answer: the comment and its writer. */
export type ReplyTarget = { id: string; name: string };

export type CommentMember = MentionMember;

/**
 * The box to comment in, or to answer a comment in. Typing "@" offers the teammates
 * whose names begin with what follows; choosing one writes "@Name " into the words,
 * and the server tags them.
 */
export function CommentForm({
  action,
  fields,
  members,
  viewerId,
  replyTo = null,
  onCancelReply,
  onSent,
}: {
  /** What sends it: `addComment` for a post, `addActivityComment` for an activity. */
  action: (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
  /** What it is on, sent along with the words (`postId`, `matchId`). */
  fields: Record<string, string>;
  members: CommentMember[];
  viewerId: string;
  replyTo?: ReplyTarget | null;
  onCancelReply?: () => void;
  onSent?: () => void;
}) {
  const [value, setValue] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useMentionPicker({ value, setValue, members, excludeId: viewerId, input });
  const { setCaret } = picker;
  const { state, pending, handleSubmit } = useFormAction(action, {
    onSuccess: () => {
      tagged.current = null;
      setValue("");
      picker.reset();
      onSent?.();
    },
  });
  // Answering a comment tags its writer first ("@Anna "), and puts the cursor after it,
  // ready to write; answering another swaps the tag, and cancelling takes it away.
  const tagged = useRef<string | null>(null);
  useEffect(() => {
    const to = replyTo?.name ?? null;
    if (to === tagged.current) return;
    const from = tagged.current;
    tagged.current = to;
    setValue((current) => {
      const next = withReplyTag(current, from, to);
      if (to) {
        requestAnimationFrame(() => {
          input.current?.focus();
          input.current?.setSelectionRange(next.length, next.length);
        });
      }
      setCaret(next.length);
      return next;
    });
  }, [replyTo, setCaret]);

  // The box is as tall as its lines (up to max-h-40, then it scrolls), and shrinks back when sent.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  const listId = `mentions-${Object.values(fields).join("-")}`;

  return (
    <form onSubmit={handleSubmit} className="relative space-y-1.5">
      {picker.open && (
        <MentionList id={listId} suggestions={picker.suggestions} active={picker.active} onChoose={picker.choose} className="bottom-full mb-2" />
      )}
      {replyTo && (
        <p className="flex items-center gap-2 px-1 text-xs text-slate-500">
          <span>
            Svarer <span className="font-semibold text-slate-700">{replyTo.name}</span>
          </span>
          <button type="button" onClick={onCancelReply} className="press-text tap-inline font-medium text-slate-500 underline-offset-2 hover:underline">
            Annuller
          </button>
        </p>
      )}
      <div className="flex items-end gap-2">
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {replyTo && <input type="hidden" name="parentId" value={replyTo.id} />}
        {/* Enter makes a new line; "Send" sends. Several lines are welcome. */}
        <textarea
          ref={input}
          name="body"
          rows={1}
          maxLength={1000}
          placeholder={replyTo ? `Svar ${replyTo.name}…` : "Skriv en kommentar… (@ for at tagge)"}
          aria-label={replyTo ? "Svar" : "Kommentar"}
          autoComplete="off"
          aria-autocomplete="list"
          aria-controls={picker.open ? listId : undefined}
          value={value}
          onChange={(event) => picker.track(event.currentTarget)}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
          onKeyDown={picker.onKeyDown}
          className="max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-2xl bg-slate-50 px-3.5 py-2.5 text-[15px] leading-snug outline-none focus:bg-white focus:ring-1 focus:ring-[var(--accent)]"
          required
        />
        <button disabled={pending} className="press-button h-11 rounded-full px-3 text-sm font-medium text-[var(--accent-text)] disabled:opacity-50">
          Send
        </button>
      </div>
      {state?.ok === false && (
        <span role="alert" className="sr-only">
          {state.error}
        </span>
      )}
    </form>
  );
}
