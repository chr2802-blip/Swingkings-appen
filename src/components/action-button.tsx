"use client";

import { useState } from "react";
import { Button, type Variant } from "@/components/ui";
import { MenuForm, MenuTrigger, useMenuSlot } from "@/components/action-menu";
import { Modal, ModalBody, ModalFooter } from "@/components/modal";
import { useFormAction } from "@/components/use-form-action";
import { useShowFresh } from "@/components/fresh";
import type { ActionResult, FormAction } from "@/lib/action-result";

/**
 * One press that calls an action with a few fixed fields — accept, mark done, delete.
 * With `confirm`, the press first asks in a drawer, for anything that cannot be undone.
 * A refusal is said beside the button rather than swallowed.
 */
export function ActionButton({
  action,
  fields,
  label,
  variant = "secondary",
  className = "",
  confirm,
  confirmLabel,
  explain,
  onDone,
  showMade = false,
}: {
  action: FormAction;
  fields: Record<string, string>;
  label: React.ReactNode;
  variant?: Variant;
  className?: string;
  /** The question asked before going ahead, e.g. "Slet bøden?". */
  confirm?: string;
  confirmLabel?: string;
  /** What the confirmation drawer says before "Det kan ikke fortrydes." */
  explain?: string;
  /** After the action has worked: where to show what it made. */
  onDone?: (result: ActionResult) => void;
  /**
   * After it has worked, the fine box's history shows what it made, pulsing (`useShowFresh`)
   * — an approved challenge's fines. For a button the server draws, which cannot be handed `onDone`.
   */
  showMade?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const menu = useMenuSlot();
  const show = useShowFresh();
  const { state, pending, handleSubmit } = useFormAction(action, {
    onSuccess: (_form, result) => {
      setAsking(false);
      menu?.close();
      onDone?.(result);
      if (showMade) void show(result);
    },
  });

  const hidden = Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);

  if (!confirm) {
    if (menu) {
      return (
        <MenuForm
          onSubmit={handleSubmit}
          pending={pending}
          variant={variant}
          label={label}
          message={state?.ok === false ? { ok: false, text: state.error } : null}
        >
          {hidden}
        </MenuForm>
      );
    }
    return (
      <form onSubmit={handleSubmit} className="inline-flex flex-col items-start gap-1">
        {hidden}
        <Button type="submit" variant={variant} disabled={pending} aria-busy={pending} className={className}>
          {label}
        </Button>
        {state?.ok === false && (
          <span role="alert" className="text-xs text-red-600">
            {state.error}
          </span>
        )}
      </form>
    );
  }

  return (
    <>
      <MenuTrigger variant={variant} className={className} onClick={() => setAsking(true)}>
        {label}
      </MenuTrigger>
      <Modal open={asking} onClose={() => setAsking(false)} title={confirm} size="drawer">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          {hidden}
          <ModalBody>
            <p className="text-sm text-slate-600">{explain ? `${explain} ` : ""}Det kan ikke fortrydes.</p>
          </ModalBody>
          <ModalFooter>
            {state?.ok === false && (
              <p role="alert" className="mb-3 text-sm text-red-600">
                {state.error}
              </p>
            )}
            <div className="flex gap-2 sm:justify-end">
              <Button type="button" variant="secondary" onClick={() => setAsking(false)} className="flex-1 sm:flex-none">
                Annuller
              </Button>
              <Button type="submit" variant="danger" disabled={pending} className="flex-1 sm:flex-none">
                {confirmLabel ?? "Ja, fortsæt"}
              </Button>
            </div>
          </ModalFooter>
        </form>
      </Modal>
    </>
  );
}
