"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { stayOnPage } from "./page-transition";
import { TURN_EVENT } from "./fresh";

export type SwipePage = {
  /** Where this page lives; the address bar follows the swipe, so a reload stays put. */
  href: string;
  title: string;
  /** The button beside the names while this page is the one shown. */
  action?: React.ReactNode;
  children: React.ReactNode;
};

/** Turns to page `index`, as a swipe or a tap on its name would. For buttons inside a page. */
const TurnTo = createContext<((index: number) => void) | null>(null);

/** A button inside one of the pages that turns to another — "Næste", "Tilbage". */
export function TurnButton({ to, className, children }: { to: number; className?: string; children: React.ReactNode }) {
  const turn = useContext(TurnTo);
  return (
    <button type="button" className={className} onClick={() => turn?.(to)}>
      {children}
    </button>
  );
}

/** How far a finger moves before it counts as going one way or the other. */
const INTENT_PX = 6;
/** How long the scroller must be still before the page it stopped on is the page. */
const SETTLE_MS = 120;
/** A tap on a dot scrolls there; if the browser never arrives, it is put there. */
const ARRIVE_MS = 1500;
/** How long after a wheel or a key the row's scrolling is still somebody's own. */
const HANDLED_MS = 1000;

/**
 * Pages side by side that a finger swipes between, under a row of their names: the one
 * shown is underlined, and its button sits beside them. The underline moves with the
 * finger, and the name and the button change when the swipe is half way — not when it
 * has ended. The names are the tabs: tap one, or use them from a keyboard, where there
 * is nothing to swipe with.
 *
 * The pages sit in a row that scrolls sideways and snaps, so the swipe is the browser's
 * own and follows the finger. At rest the pages not shown are collapsed and invisible:
 * the document is as tall as the page shown, and the others are out of the tab order.
 * They are shown again when a finger moves sideways, and put away when the scroller has stopped.
 *
 * Until the script has run there is no row, only the page asked for — so the first paint
 * is right whichever address was opened.
 */
export function SwipePages({
  pages,
  initial: asked,
  label = "Bødekassens sider",
}: {
  pages: SwipePage[];
  /** The page shown first; left out, the one whose `href` is the address. */
  initial?: number;
  /** What the row of names is called to a screen reader. */
  label?: string;
}) {
  const pathname = usePathname();
  const initial = asked ?? Math.max(0, pages.findIndex((page) => page.href === pathname));
  // `active` is the page the scroller rests on; `shown` is the one nearest right now, mid-swipe.
  const [active, setActive] = useState(initial);
  const [shown, setShown] = useState(initial);
  const [resting, setResting] = useState(true);
  const [ready, setReady] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const line = useRef<HTMLSpanElement>(null);
  const tablist = useRef<HTMLDivElement>(null);
  // What the listeners read: they are attached once and outlive any one render.
  const live = useRef({ active, resting, touching: false, target: null as number | null, timer: 0, deadline: 0, handled: 0 });
  live.current.active = active;

  /** Puts the underline under page `at`, which is a fraction while the row is between two. */
  const underline = useCallback((at: number) => {
    const from = tabs.current[Math.floor(at)];
    const to = tabs.current[Math.ceil(at)] ?? from;
    if (!line.current || !from || !to) return;
    const part = at - Math.floor(at);
    line.current.style.width = `${from.offsetWidth + (to.offsetWidth - from.offsetWidth) * part}px`;
    line.current.style.translate = `${from.offsetLeft + (to.offsetLeft - from.offsetLeft) * part}px 0`;
  }, []);
  live.current.resting = resting;

  const settle = useCallback(() => {
    const el = scroller.current;
    const now = live.current;
    window.clearTimeout(now.timer);
    if (!el || now.resting || now.touching) return;
    const width = el.clientWidth || 1;
    if (now.target !== null) {
      // On the way to a tapped dot: wait until it is there, but not for ever.
      if (Math.abs(el.scrollLeft - now.target * width) > 2 && Date.now() < now.deadline) {
        now.timer = window.setTimeout(settle, SETTLE_MS);
        return;
      }
    }
    const index = now.target ?? Math.min(pages.length - 1, Math.max(0, Math.round(el.scrollLeft / width)));
    const changed = index !== now.active;
    now.target = null;
    flushSync(() => {
      setActive(index);
      setShown(index);
      setResting(true);
    });
    underline(index);
    if (changed) {
      // The new page starts at its top: if the names have scrolled away, bring them back.
      const row = names.current;
      if (row && row.getBoundingClientRect().top < 0) row.scrollIntoView({ block: "start" });
      // The page is already here, swiped to: it does not come in a second time.
      stayOnPage(pages[index].href);
      window.history.replaceState(null, "", pages[index].href);
    }
    // `underline` never changes (its own dependencies are none), so naming it re-makes nothing.
  }, [pages, underline]);

  /** Shows the neighbours, ready to be swiped to. */
  const open = useCallback(() => {
    if (live.current.resting) flushSync(() => setResting(false));
  }, []);

  // Before the first paint with the row: stand on the page that was asked for.
  useLayoutEffect(() => {
    setReady(true);
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (ready && el) el.scrollLeft = live.current.active * el.clientWidth;
    underline(live.current.active);
  }, [ready, underline]);
  // The names change width with the font and the window; the underline follows.
  // When the names are wider than the screen they scroll sideways: keep the one shown in view.
  useEffect(() => {
    const list = tablist.current;
    const tab = tabs.current[shown];
    if (!list || !tab) return;
    const left = tab.offsetLeft - 16;
    const right = tab.offsetLeft + tab.offsetWidth + 16 - list.clientWidth;
    if (list.scrollLeft > left) list.scrollLeft = left;
    else if (list.scrollLeft < right) list.scrollLeft = right;
  }, [shown]);

  useEffect(() => {
    if (!names.current) return;
    const watch = new ResizeObserver(() => {
      const el = scroller.current;
      underline(el && !live.current.resting ? el.scrollLeft / (el.clientWidth || 1) : live.current.active);
    });
    watch.observe(names.current);
    return () => watch.disconnect();
  }, [underline]);

  const goTo = useCallback(
    (index: number) => {
      const el = scroller.current;
      const now = live.current;
      if (!el || index === now.active || index < 0 || index >= pages.length) return;
      open();
      now.target = index;
      now.deadline = Date.now() + ARRIVE_MS;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollTo({ left: index * el.clientWidth, behavior: calm ? "auto" : "smooth" });
      window.clearTimeout(now.timer);
      now.timer = window.setTimeout(settle, SETTLE_MS);
    },
    [open, pages.length, settle],
  );

  // Asked from outside to turn to a page by its address (a fine given: the history slides in).
  useEffect(() => {
    const turn = (event: Event) => {
      const href = (event as CustomEvent<{ href?: string }>).detail?.href;
      const index = pages.findIndex((page) => page.href === href);
      if (index === -1) return;
      event.preventDefault();
      goTo(index);
    };
    window.addEventListener(TURN_EVENT, turn);
    return () => window.removeEventListener(TURN_EVENT, turn);
  }, [goTo, pages]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const now = live.current;
    const wait = () => {
      window.clearTimeout(now.timer);
      now.timer = window.setTimeout(settle, SETTLE_MS);
    };
    // A trackpad or a keyboard scrolls the row without ever touching it.
    const handled = () => {
      now.handled = Date.now();
    };
    const scrolled = () => {
      const off = Math.abs(el.scrollLeft - now.active * el.clientWidth) > 2;
      // Nobody moved it: the browser brought something on the page into view, and a page
      // whose button sits to one side snapped to its neighbour. It goes back where it was.
      if (off && now.resting && !now.touching && now.target === null && Date.now() - now.handled > HANDLED_MS) {
        el.scrollLeft = now.active * el.clientWidth;
        return;
      }
      if (off) open();
      // The names keep up with the finger: the underline every frame, the name at half way.
      if (!now.resting) {
        const at = Math.min(pages.length - 1, Math.max(0, el.scrollLeft / (el.clientWidth || 1)));
        underline(at);
        setShown(Math.round(at));
      }
      wait();
    };
    // Where the finger landed, until it has shown which way it is going (then null).
    let start: { x: number; y: number } | null = null;
    const down = (event: TouchEvent) => {
      now.touching = true;
      now.target = null;
      window.clearTimeout(now.timer);
      const touch = event.touches[0];
      start = touch ? { x: touch.clientX, y: touch.clientY } : null;
    };
    // The neighbours are shown only for a finger going sideways. Shown, they make the page
    // as tall as the tallest of them; a finger scrolling up and down could then run on
    // into empty space below the page, which jumped back when they were put away.
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!start || !touch) return;
      const dx = Math.abs(touch.clientX - start.x);
      const dy = Math.abs(touch.clientY - start.y);
      if (Math.max(dx, dy) < INTENT_PX) return;
      start = null;
      if (dx > dy) open();
    };
    const up = () => {
      now.touching = false;
      wait();
    };
    // Native listeners on purpose: a dialog is a portal, and React would bubble its touches here.
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", up, { passive: true });
    el.addEventListener("touchcancel", up, { passive: true });
    el.addEventListener("scroll", scrolled, { passive: true });
    el.addEventListener("wheel", handled, { passive: true });
    el.addEventListener("keydown", handled);
    return () => {
      el.removeEventListener("wheel", handled);
      el.removeEventListener("keydown", handled);
      window.clearTimeout(now.timer);
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", up);
      el.removeEventListener("touchcancel", up);
      el.removeEventListener("scroll", scrolled);
    };
  }, [open, settle, underline, pages.length]);

  return (
    <TurnTo.Provider value={goTo}>
      <div ref={names} className="mb-3 flex min-h-9 scroll-mt-24 items-center justify-between gap-3">
        <div
          ref={tablist}
          role="tablist"
          aria-label={label}
          className="scrollbar-hidden relative flex min-w-0 gap-4 overflow-x-auto"
        >
          {pages.map((page, index) => (
            <button
              key={page.href}
              type="button"
              role="tab"
              ref={(el) => {
                tabs.current[index] = el;
              }}
              aria-selected={index === shown}
              onClick={() => goTo(index)}
              // Until the script has placed the moving underline, the name carries its own.
              className={`press-text flex min-h-8 shrink-0 items-center border-b-2 py-1.5 text-xs font-semibold whitespace-nowrap tracking-wider uppercase transition-colors duration-200 ${
                index === shown ? "text-slate-900" : "text-slate-400"
              } ${index === shown && !ready ? "border-[var(--accent)]" : "border-transparent"}`}
            >
              {page.title}
            </button>
          ))}
          <span ref={line} hidden={!ready} className="absolute bottom-0 left-0 h-0.5 bg-[var(--accent)]" />
        </div>
        {pages.map(
          (page, index) =>
            page.action && (
              <div key={page.href} hidden={index !== shown} className={index === shown ? "flex shrink-0 gap-2" : undefined}>
                {page.action}
              </div>
            ),
        )}
      </div>

      {/*
        The gutter between two pages mid-swipe is the page's own margin, pulled in and put back.
        The row reaches the bottom of the screen, so a short page can be swiped below its content.
      */}
      <div
        ref={scroller}
        className={ready ? "scrollbar-hidden -mx-4 flex min-h-[calc(100dvh-30rem)] snap-x snap-mandatory overflow-x-auto overscroll-x-contain" : ""}
      >
        {pages.map((page, index) => {
          const away = resting && index !== active;
          return (
            <div
              key={page.href}
              role="tabpanel"
              aria-label={page.title}
              hidden={!ready && away}
              // `relative`, so what a page places absolutely (an `sr-only` word in a row) is
              // put away with it. Left to the app's page, those words kept their place far
              // down a long history and the document stayed as tall as it: a short page
              // could be scrolled past its end, into the bare frame behind it.
              className={ready ? `relative w-full shrink-0 snap-start snap-always px-4 pb-4 ${away ? "invisible h-0 overflow-hidden" : ""}` : ""}
            >
              {page.children}
            </div>
          );
        })}
      </div>
    </TurnTo.Provider>
  );
}
