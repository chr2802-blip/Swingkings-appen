import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import { SafeAnalytics } from "@/components/safe-analytics";
import { getCurrentUser } from "@/lib/auth";
import { BANDS, DEFAULT_THEME, darkBand } from "@/lib/theme";
import { CAPTURE_INSTALL_PROMPT, statusBarStyle } from "@/lib/install";
import "./globals.css";

/**
 * Vendored rather than fetched through `next/font/google`, which makes a live request to
 * Google Fonts on every build — a network flake there would fail the deploy.
 */
const heading = localFont({
  src: "./fonts/quicksand-variable.woff2",
  weight: "500 700",
  variable: "--font-heading",
  display: "swap",
});

/**
 * Figures — kroner, counts, a position in the table — in a narrow, upright face like a
 * scoreboard's (`.font-score`). Oswald, SIL Open Font License; vendored for the same reason.
 */
const score = localFont({
  src: "./fonts/oswald-variable.woff2",
  weight: "400 700",
  variable: "--font-score",
  display: "swap",
});

async function currentTheme() {
  return (await getCurrentUser())?.teamTheme ?? DEFAULT_THEME;
}

/**
 * The iPhone's status bar: on iOS 18 and older the clock goes white over our own header on a
 * dark frame; from iOS 26 iOS colours it with `themeColor` itself (`statusBarStyle`).
 */
export async function generateMetadata(): Promise<Metadata> {
  const dark = darkBand(await currentTheme());
  const style = statusBarStyle(dark, (await headers()).get("user-agent") ?? "");
  return {
    title: "Swingkings",
    description: "Bødekasse, opgaver, chat og feed for holdet.",
    manifest: "/manifest.webmanifest",
    // Written by hand: Next's `appleWebApp` always writes a status bar style, "default" at least,
    // and from iOS 26 the tag must be missing altogether for iOS to take `themeColor`.
    other: {
      "mobile-web-app-capable": "yes",
      "apple-mobile-web-app-title": "Swingkings",
      ...(style && { "apple-mobile-web-app-status-bar-style": style }),
    },
  };
}

export async function generateViewport(): Promise<Viewport> {
  return {
    themeColor: BANDS[await currentTheme()],
    width: "device-width",
    initialScale: 1,
    maximumScale: 1,
    userScalable: false,
    viewportFit: "cover",
  };
}

/**
 * The team's colour goes on the document itself, because sheets are portalled into
 * <body> and would otherwise wear the previous team's colours.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = await currentTheme();
  return (
    <html lang="da" data-theme={theme} suppressHydrationWarning className={`${heading.variable} ${score.variable}`}>
      <body className="min-h-screen text-slate-900 antialiased">
        {/* Before React: a phone without the app is marked for the gate before the first paint, and Chrome's install prompt can arrive before anything hydrates. */}
        <script dangerouslySetInnerHTML={{ __html: CAPTURE_INSTALL_PROMPT }} />
        {/* Under the phone's clock on pages with no header, so white text there has its frame. */}
        <div aria-hidden className="fixed inset-x-0 top-0 z-50 h-[env(safe-area-inset-top)] bg-[var(--band)]" />
        {children}
        <SafeAnalytics />
      </body>
    </html>
  );
}
