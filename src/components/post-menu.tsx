"use client";

import { createContext, useContext, useState } from "react";
import { Modal, ModalBody, ModalFooter } from "@/components/modal";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { DialogForm } from "@/components/form-dialog";
import { MultiPhotoField } from "@/components/multi-photo-field";
import { MentionTextarea, type MentionMember } from "@/components/mention-picker";
import { useFormAction } from "@/components/use-form-action";
import { closePoll, deletePost, editPost, pinPost, showPollResults } from "@/app/actions/social";
import { MAX_POLL_OPTIONS, MAX_POST_PHOTOS } from "@/lib/polls";
import type { PollViewData } from "@/components/poll-view";
import type { FormAction } from "@/lib/action-result";

/** Whether the viewer is choosing again in the post's poll — set from the menu, read by the poll. */
const ChangingVote = createContext<{ changing: boolean; setChanging: (value: boolean) => void }>({
  changing: false,
  setChanging: () => {},
});

export function PostState({ children }: { children: React.ReactNode }) {
  const [changing, setChanging] = useState(false);
  return <ChangingVote.Provider value={{ changing, setChanging }}>{children}</ChangingVote.Provider>;
}

export function useChangingVote() {
  return useContext(ChangingVote);
}

type Step = "menu" | "delete" | "close" | "show";

/**
 * The ⋯ in a post's corner, with everything one can do to it: pin it to the top, edit it,
 * vote again, close the poll, show its hidden result and delete the post. Only what this viewer may do is listed;
 * pinning a team's post is for everybody on it, a club post's for the club's admins. Who voted for what is not here:
 * that opens from the poll's "x har stemt" (`PollView`).
 */
export function PostMenu({
  postId,
  body,
  photoIds,
  pinned,
  canChange,
  canPin = true,
  poll,
  members = null,
  viewerId,
}: {
  postId: string;
  body: string | null;
  photoIds: string[];
  pinned: boolean;
  /** The author and the team's admins (a club post's: the club's admins): edit and delete. */
  canChange: boolean;
  /** Everybody on the team pins the team's posts; a club post only its club's admins. */
  canPin?: boolean;
  poll: PollViewData | null;
  /** The team, for tagging in the words when editing; null on a club post, which tags nobody. */
  members?: MentionMember[] | null;
  viewerId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState<Step>("menu");
  const { setChanging } = useChangingVote();
  const pin = useFormAction(pinPost, { onSuccess: () => setOpen(false) });

  const canChangeVote = poll !== null && poll.open && poll.hasVoted && !poll.anonymous;
  const canClose = poll !== null && poll.open && poll.canClose;
  const canShowResults = poll !== null && poll.canShowResults;

  const close = () => setOpen(false);
  // Nothing this viewer may do to it: no ⋯ at all.
  if (!canPin && !canChange && !canChangeVote && !canClose && !canShowResults) return null;
  const show = (next: Step) => {
    setStep(next);
    setOpen(true);
  };
  const titles: Record<Step, string> = {
    menu: "Opslag",
    delete: "Slet opslaget?",
    close: "Luk afstemningen?",
    show: "Offentliggør resultatet?",
  };
  const item = "press-card flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm hover:bg-slate-100";

  return (
    <>
      <button
        type="button"
        onClick={() => show("menu")}
        aria-label="Handlinger"
        className="press-button -mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      <Modal open={open} onClose={close} title={titles[step]} size="drawer">
        {step === "menu" && (
          <ModalBody>
            <ul className="-mx-2 space-y-0.5">
              {canPin && (
              <li>
                <form onSubmit={pin.handleSubmit}>
                  <input type="hidden" name="id" value={postId} />
                  <input type="hidden" name="pinned" value={pinned ? "off" : "on"} />
                  <button type="submit" className={item} disabled={pin.pending} aria-busy={pin.pending}>
                    <span aria-hidden>📌</span> {pinned ? "Frigør fra toppen" : "Fastgør øverst"}
                  </button>
                  {pin.state?.ok === false && (
                    <p role="alert" className="px-3 text-sm text-red-600">
                      {pin.state.error}
                    </p>
                  )}
                </form>
              </li>
              )}
              {canChange && (
                <li>
                  <button
                    type="button"
                    className={item}
                    onClick={() => {
                      close();
                      setEditing(true);
                    }}
                  >
                    <span aria-hidden>✏️</span> Rediger opslag
                  </button>
                </li>
              )}
              {canChangeVote && (
                <li>
                  <button
                    type="button"
                    className={item}
                    onClick={() => {
                      setChanging(true);
                      close();
                    }}
                  >
                    <span aria-hidden>🔄</span> Skift stemme
                  </button>
                </li>
              )}
              {canClose && (
                <li>
                  <button type="button" className={item} onClick={() => setStep("close")}>
                    <span aria-hidden>🔒</span> Luk afstemning
                  </button>
                </li>
              )}
              {canShowResults && (
                <li>
                  <button type="button" className={item} onClick={() => setStep("show")}>
                    <span aria-hidden>📣</span> Offentliggør resultat
                  </button>
                </li>
              )}
              {canChange && (
                <li>
                  <button type="button" className={`${item} text-red-600`} onClick={() => setStep("delete")}>
                    <span aria-hidden>🗑️</span> Slet opslag
                  </button>
                </li>
              )}
            </ul>
          </ModalBody>
        )}
        {step === "delete" && (
          <Confirm action={deletePost} fields={{ id: postId }} label="Slet" onBack={() => setStep("menu")} onDone={close} />
        )}
        {step === "close" && poll && (
          <Confirm
            action={closePoll}
            fields={{ pollId: poll.id }}
            label="Luk den"
            note="Resultatet bliver vist for alle, og der kan ikke stemmes mere."
            onBack={() => setStep("menu")}
            onDone={close}
          />
        )}
        {step === "show" && poll && (
          <Confirm
            action={showPollResults}
            fields={{ pollId: poll.id }}
            label="Offentliggør"
            variant="primary"
            note={
              poll.open
                ? "Alle der har stemt, ser resultatet med det samme, og alle får besked. Afstemningen er stadig åben. Det kan ikke skjules igen."
                : "Alle ser resultatet, og alle får besked. Det kan ikke skjules igen."
            }
            onBack={() => setStep("menu")}
            onDone={close}
          />
        )}
      </Modal>
      {canChange && (
        <Modal open={editing} onClose={() => setEditing(false)} title="Rediger opslag">
          {editing && (
            <DialogForm action={editPost} submitLabel="Gem" onDone={() => setEditing(false)} onCancel={() => setEditing(false)}>
              <input type="hidden" name="id" value={postId} />
              <MultiPhotoField max={MAX_POST_PHOTOS} initial={photoIds} />
              <Field label="Tekst" htmlFor={`body-${postId}`}>
                {members ? (
                  <MentionTextarea id={`body-${postId}`} name="body" members={members} viewerId={viewerId} rows={4} maxLength={4000} defaultValue={body ?? ""} />
                ) : (
                  <Textarea id={`body-${postId}`} name="body" rows={4} maxLength={4000} defaultValue={body ?? ""} />
                )}
              </Field>
              {poll && poll.open && <PollAnswersField poll={poll} />}
              {poll && !poll.open && <p className="text-xs text-slate-500">Afstemningen er lukket, så svarene kan ikke ændres.</p>}
            </DialogForm>
          )}
        </Modal>
      )}
    </>
  );
}

/**
 * An open poll's answers, in the edit dialog: typed ones are reworded, and more are added.
 * One is taken off only while nobody has voted — after that the ✕ is not drawn, and the
 * action refuses it too (`planPollAnswers`). Players from the roster stay as they are.
 */
function PollAnswersField({ poll }: { poll: PollViewData }) {
  const players = poll.options.filter((o) => o.isPlayer);
  const [rows, setRows] = useState(() =>
    poll.options.filter((o) => !o.isPlayer).map((o, key) => ({ key, id: o.id as string | null, text: o.text })),
  );
  const [nextKey, setNextKey] = useState(rows.length);
  const canRemove = poll.ballots === 0;
  const total = players.length + rows.length;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium">Svarmuligheder</legend>
      <input type="hidden" name="pollAnswers" value="on" />
      {players.length > 0 && (
        <p className="text-xs text-slate-500">{players.map((p) => p.text).join(", ")}</p>
      )}
      {rows.map((row, index) => (
        <div key={row.key} className="flex gap-2">
          <input type="hidden" name="pollAnswerId" value={row.id ?? ""} />
          <Input
            name="pollAnswer"
            value={row.text}
            onChange={(e) => setRows((all) => all.map((r) => (r.key === row.key ? { ...r, text: e.target.value } : r)))}
            maxLength={200}
            aria-label={`Svar ${players.length + index + 1}`}
            placeholder={`Svar ${players.length + index + 1}`}
          />
          {(canRemove || row.id === null) && total > 2 && (
            <Button
              type="button"
              variant="ghost"
              aria-label={`Fjern svar ${players.length + index + 1}`}
              onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}
            >
              ✕
            </Button>
          )}
        </div>
      ))}
      {total < MAX_POLL_OPTIONS && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setRows((all) => [...all, { key: nextKey, id: null, text: "" }]);
            setNextKey((k) => k + 1);
          }}
        >
          + Tilføj svar
        </Button>
      )}
      {!canRemove && <p className="text-xs text-slate-500">Der er stemt, så svar kan rettes og tilføjes, men ikke fjernes.</p>}
    </fieldset>
  );
}

function Confirm({
  action,
  fields,
  label,
  note = "Det kan ikke fortrydes.",
  variant = "danger",
  onBack,
  onDone,
}: {
  action: FormAction;
  fields: Record<string, string>;
  label: string;
  note?: string;
  variant?: "danger" | "primary";
  onBack: () => void;
  onDone: () => void;
}) {
  const { state, pending, handleSubmit } = useFormAction(action, { onSuccess: onDone });
  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <ModalBody>
        <p className="text-sm text-slate-600">{note}</p>
      </ModalBody>
      <ModalFooter>
        {state?.ok === false && (
          <p role="alert" className="mb-3 text-sm text-red-600">
            {state.error}
          </p>
        )}
        <div className="flex gap-2 sm:justify-end">
          <Button type="button" variant="secondary" onClick={onBack} className="flex-1 sm:flex-none">
            Tilbage
          </Button>
          <Button type="submit" variant={variant} disabled={pending} className="flex-1 sm:flex-none">
            {label}
          </Button>
        </div>
      </ModalFooter>
    </form>
  );
}
