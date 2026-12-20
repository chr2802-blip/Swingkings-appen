"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Avatar } from "@/components/photo";
import { Textarea } from "@/components/ui";
import { EVERYONE, activeMention, insertMention, offersEveryone, suggestMembers } from "@/lib/mentions";

export type MentionMember = { userId: string; name: string; photoId: string | null };

/** "@alle" in the list of names offered: the whole team. Its id is no person's. */
const ALL: MentionMember = { userId: "@alle", name: EVERYONE, photoId: null };

/**
 * Tagging while typing, for a box whose words the caller holds (`value`): typing "@"
 * offers the teammates whose names begin with what follows, and choosing one writes
 * "@Name " into the words; "@alle" is offered after the names, for the whole team. Shared
 * by the comment box, a post's text and the chat.
 */
export function useMentionPicker({
  value,
  setValue,
  members,
  excludeId,
  input,
}: {
  value: string;
  setValue: (value: string) => void;
  members: MentionMember[];
  /** The writer, who is not offered. */
  excludeId?: string;
  input: RefObject<HTMLTextAreaElement | null>;
}) {
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  /** Where the caret goes once the chosen name is in the box. */
  const placeCaret = useRef<number | null>(null);

  // Before anything else can happen: the box has the name, and the caret goes after it now,
  // not a frame later, when a key pressed straight away has already been written at the end.
  useLayoutEffect(() => {
    const at = placeCaret.current;
    if (at === null) return;
    placeCaret.current = null;
    input.current?.focus();
    input.current?.setSelectionRange(at, at);
  });

  const mention = activeMention(value, caret);
  const suggestions =
    mention && mention.start !== dismissed
      ? [...suggestMembers(mention.query, members, excludeId), ...(members.length > 0 && offersEveryone(mention.query) ? [ALL] : [])]
      : [];
  const open = suggestions.length > 0;
  const active = Math.min(highlight, suggestions.length - 1);

  function track(element: HTMLTextAreaElement) {
    setValue(element.value);
    setCaret(element.selectionStart ?? element.value.length);
    setHighlight(0);
  }

  function choose(member: MentionMember) {
    if (!mention) return;
    const next = insertMention(value, mention.start, caret, member.name);
    setValue(next.value);
    setCaret(next.caret);
    placeCaret.current = next.caret;
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlight((active + step + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      choose(suggestions[active]!);
    } else if (event.key === "Escape") {
      // Closes the list, not the drawer around it.
      event.preventDefault();
      event.stopPropagation();
      setDismissed(mention!.start);
    }
  }

  /** After sending: the box is empty again. */
  function reset() {
    setCaret(0);
    setDismissed(null);
  }

  return { suggestions, open, active, choose, track, setCaret, onKeyDown, reset };
}

/** The teammates offered while tagging; pressing one writes their name into the words. */
export function MentionList({
  id,
  suggestions,
  active,
  onChoose,
  className,
}: {
  id: string;
  suggestions: MentionMember[];
  active: number;
  onChoose: (member: MentionMember) => void;
  /** Where it lies: above the comment box, below a post's text. */
  className: string;
}) {
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Tag en holdkammerat"
      className={`absolute right-0 left-0 z-10 overflow-hidden rounded-2xl bg-white py-1 shadow-lg ring-1 ring-slate-200 ${className}`}
    >
      {suggestions.map((member, index) => (
        <li
          key={member.userId}
          role="option"
          aria-selected={index === active}
          // Pressing must not take the focus from the box, or the caret is lost.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onChoose(member)}
          className={`flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm ${index === active ? "bg-slate-100" : ""}`}
        >
          {member === ALL ? (
            <>
              <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100">
                👥
              </span>
              <span>
                @{EVERYONE} <span className="text-slate-500">· hele holdet</span>
              </span>
            </>
          ) : (
            <>
              <span aria-hidden className="shrink-0">
                <Avatar name={member.name} photoId={member.photoId} size="sm" />
              </span>
              <span>{member.name}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * A post's text, where teammates are tagged as in a comment. Uncontrolled from the
 * outside: it starts at `defaultValue` and is posted as `name`.
 */
export function MentionTextarea({
  id,
  name,
  members,
  viewerId,
  defaultValue = "",
  rows,
  maxLength,
  placeholder,
}: {
  id: string;
  name: string;
  members: MentionMember[];
  viewerId?: string;
  defaultValue?: string;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useMentionPicker({ value, setValue, members, excludeId: viewerId, input });
  const listId = `mentions-${id}`;
  return (
    <div className="relative">
      <Textarea
        ref={input}
        id={id}
        name={name}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        autoComplete="off"
        aria-autocomplete="list"
        aria-controls={picker.open ? listId : undefined}
        value={value}
        onChange={(event) => picker.track(event.currentTarget)}
        onSelect={(event) => picker.setCaret(event.currentTarget.selectionStart ?? 0)}
        onKeyDown={picker.onKeyDown}
      />
      {picker.open && (
        <MentionList id={listId} suggestions={picker.suggestions} active={picker.active} onChoose={picker.choose} className="top-full mt-1" />
      )}
    </div>
  );
}
