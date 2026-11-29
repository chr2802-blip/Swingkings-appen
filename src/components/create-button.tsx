"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { ActionMenu } from "@/components/action-menu";
import { FeedbackDialog } from "@/components/feedback-dialog";

/**
 * The tab's "+" button. On a phone it sits in the middle of the tab bar and, when the bar
 * slides away on the way down a page, slides to the bottom right corner instead and stays
 * (the CSS is `.app-create` in globals.css); from `md` up it is in that corner all along.
 *
 * Every "+" opens the "Opret" drawer, whose last row is "Feedback eller fejl": a page's
 * `CreateMenu` holds its own ways to make something above it, and on a page with none
 * `FeedbackCreate` (in the app layout) draws a "+" with that row alone. The chat has no
 * "+" (its message box sits there); the tab bar shows a greyed-out one in its place.
 */

const noChange = () => () => {};

/** How many page "+"s are mounted: while one is, the layout's fallback stays away. */
let pageMenus = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const changed = () => listeners.forEach((listener) => listener());

/**
 * Drawn into <body>: the page sits in an element that animates in, and a transformed
 * ancestor would make `fixed` mean "fixed to the page" instead of to the screen.
 */
export function CreateFab({
  label,
  onClick,
  expanded,
  above = expanded,
}: {
  label: string;
  onClick: () => void;
  expanded?: boolean;
  /** Drawn over the sheets rather than under them: while its drawer is open or leaving. */
  above?: boolean;
}) {
  const browser = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );
  if (!browser) return null;
  return createPortal(
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      onClick={onClick}
      className={`press-icon app-create fixed ${above ? "z-[60]" : "z-[45]"} flex h-15 w-15 items-center justify-center rounded-full bg-[var(--create)] text-[var(--create-text)] shadow-[0_10px_24px_-6px_rgb(15_25_40/0.6)] ring-4 ring-[var(--band)] hover:bg-[var(--create-hover)] md:ring-0`}
    >
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden>
        <path d="M12 5v14M5 12h14" />
      </svg>
    </button>,
    document.body,
  );
}

/** The "Opret" drawer: the page's own rows given, and "Feedback eller fejl" last. */
function OpretMenu({ children }: { children?: React.ReactNode }) {
  return (
    <ActionMenu label="Opret" roomBelow trigger={({ open, above, toggle }) => <CreateFab label="Opret" onClick={toggle} expanded={open} above={above} />}>
      {children}
      <FeedbackDialog />
    </ActionMenu>
  );
}

/**
 * A page's "+": a drawer with a row for each dialog given, and "Feedback eller fejl", and it
 * stays above the drawer as its ×.
 */
export function CreateMenu({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    pageMenus += 1;
    changed();
    return () => {
      pageMenus -= 1;
      changed();
    };
  }, []);
  return <OpretMenu>{children}</OpretMenu>;
}

/** The chat's message box sits where the "+" would. */
const NO_CREATE = ["/chat"];

/** The layout's "+" on a page that has none of its own: only "Feedback eller fejl". */
export function FeedbackCreate() {
  const pathname = usePathname();
  // Until the browser has counted, a page's own "+" may be on its way: none is drawn.
  const pageHasOne = useSyncExternalStore(
    subscribe,
    () => pageMenus > 0,
    () => true,
  );
  if (pageHasOne || NO_CREATE.some((path) => pathname === path || pathname.startsWith(path + "/"))) return null;
  return <OpretMenu />;
}
