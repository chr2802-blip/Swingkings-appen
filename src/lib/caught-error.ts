/**
 * The last error the app ran into in this browser, so "Feedback eller fejl" can offer to
 * send it along. Caught by `ErrorCatcher` (uncaught errors and rejected promises) and by
 * the error page; kept in memory only, and forgotten after `KEEP_MS`. Browser-safe.
 */

/** An error older than this has nothing to do with what is being reported. */
export const KEEP_MS = 15 * 60 * 1000;

type Caught = { text: string; at: number; path: string };

let last: Caught | null = null;

/** An error as words: its name and message, the server's digest, and the start of its stack. */
export function describeError(error: unknown, digest?: string): string {
  const parts: string[] = [];
  if (error instanceof Error) {
    parts.push(error.name && error.name !== "Error" ? `${error.name}: ${error.message}` : error.message);
    const stack = error.stack?.split("\n").slice(1, 8).join("\n").trim();
    if (stack) parts.push(stack);
  } else if (typeof error === "string") {
    parts.push(error);
  } else if (error !== undefined && error !== null) {
    try {
      parts.push(JSON.stringify(error));
    } catch {
      parts.push(String(error));
    }
  }
  const code = digest ?? (error as { digest?: unknown } | null)?.digest;
  if (typeof code === "string" && code) parts.push(`Digest: ${code}`);
  return parts.filter(Boolean).join("\n") || "Ukendt fejl";
}

export function rememberError(text: string, path: string, now = Date.now()) {
  last = { text, at: now, path };
}

/** The error caught last, with the page it happened on — or null when none is recent. */
export function lastError(now = Date.now()): { text: string; path: string } | null {
  if (!last || now - last.at > KEEP_MS) return null;
  return { text: last.text, path: last.path };
}

export function forgetError() {
  last = null;
}
