"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

/** How long the rain falls, before it is taken away. */
const RAIN_MS = 2600;
const DROPS = 28;

/**
 * A word in the chat (`chatEffect`) rains its emojis down the screen once: over everything,
 * hidden from screen readers, never in the way of a press. Nothing falls for somebody who
 * asked their phone for less motion. A new `shower` (another message) starts it again.
 */
export function EmojiRain({ shower }: { shower: { id: string; emojis: string[] } | null }) {
  const [falling, setFalling] = useState<string | null>(null);
  useEffect(() => {
    if (!shower) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setFalling(shower.id);
    const timer = setTimeout(() => setFalling(null), RAIN_MS);
    return () => clearTimeout(timer);
  }, [shower]);
  const drops = useMemo(
    () =>
      Array.from({ length: DROPS }, (_, index) => ({
        emoji: shower?.emojis[index % shower.emojis.length] ?? "",
        left: (index * 37) % 100,
        delay: (index * 89) % 900,
        size: 1.4 + ((index * 13) % 10) / 10,
        drift: ((index * 53) % 60) - 30,
      })),
    [shower],
  );
  if (!shower || falling !== shower.id) return null;
  return createPortal(
    <div aria-hidden data-rain={shower.emojis.join("")} className="pointer-events-none fixed inset-0 z-[100] overflow-hidden">
      {drops.map((drop, index) => (
        <span
          key={index}
          className="emoji-drop absolute -top-12"
          style={
            {
              left: `${drop.left}%`,
              fontSize: `${drop.size}rem`,
              animationDelay: `${drop.delay}ms`,
              "--drift": `${drop.drift}px`,
            } as React.CSSProperties
          }
        >
          {drop.emoji}
        </span>
      ))}
    </div>,
    document.body,
  );
}
