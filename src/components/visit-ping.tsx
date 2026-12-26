"use client";

import { useEffect } from "react";
import { formatInZone } from "@/lib/time";

/**
 * Tells the server the app was used today (`/api/visit`), when it opens and when it is
 * brought back into view — an installed app can stay open for days. Once a day is enough,
 * and a phone showing the gate in place of the app has not used it. Draws nothing.
 */
export function VisitPing() {
  useEffect(() => {
    let told = "";
    const tell = async () => {
      if (document.visibilityState !== "visible" || document.documentElement.hasAttribute("data-needs-app")) return;
      const today = formatInZone(new Date(), "yyyy-MM-dd");
      if (told === today) return;
      told = today;
      const sent = await fetch("/api/visit", { method: "POST" }).then((r) => r.ok, () => false);
      // Offline, say: the next time it comes into view tries again.
      if (!sent) told = "";
    };
    void tell();
    document.addEventListener("visibilitychange", tell);
    return () => document.removeEventListener("visibilitychange", tell);
  }, []);
  return null;
}
