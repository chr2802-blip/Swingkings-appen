"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal, ModalBody, ModalFooter } from "@/components/modal";
import { Button, buttonClass } from "@/components/ui";
import { LogoutButton } from "@/components/logout-button";
import {
  inAppName,
  iosSafariLook,
  isIosGuide,
  isPhone,
  mustMoveFrom,
  openInHref,
  rightBrowserFor,
  type Guide,
  type IosSafariLook,
  type RightBrowser,
} from "@/lib/install";
import { useAppOnPhone, useInstall, waitForPrompt } from "@/lib/install-client";

/**
 * Getting Swingkings onto the home screen. On a phone it is the only way in: until it is
 * opened from the home screen, the app's frame shows `AppGate` instead (only login,
 * invitations and `/hent-appen` work in a browser). One button everywhere ("Hent appen"):
 * on Android it opens Chrome's own install prompt, on an iPhone — which has none — it opens
 * a drawer that walks through the share sheet step by step. In the wrong browser
 * (Messenger, Facebook, Samsung Internet…) `OpenInRightBrowser` comes first:
 * one press to Safari or Chrome. On a computer the app works in the browser, with a card
 * on the overview and a section on the profile.
 */

// ——— Icons ————————————————————————————————————————————————————————————————

function DownloadIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.2">
      <path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 19.5h14" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The iPhone's share symbol: a box with an arrow out of the top. */
function ShareIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9">
      <path d="M12 3v12M8 7l4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.5 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5h-2" strokeLinecap="round" />
    </svg>
  );
}

function AddSquareIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9">
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8.5v7M8.5 12h7" strokeLinecap="round" />
    </svg>
  );
}

function DotsIcon({ vertical = false, className = "h-5 w-5" }: { vertical?: boolean; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={`${className} ${vertical ? "rotate-90" : ""}`} fill="currentColor">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  );
}

function MenuIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M5 7h14M5 12h14M5 17h14" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.6">
      <path d="m5 12.5 4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AppTile({ className = "h-12 w-12" }: { className?: string }) {
  return (
    <Image
      src="/icon-192.png"
      alt=""
      width={192}
      height={192}
      className={`${className} shrink-0 rounded-[22%] shadow-md ring-1 ring-black/5`}
    />
  );
}

/** A word on the phone's own screen, drawn the way the phone draws it. */
function Chip({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="mx-0.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 align-middle text-[0.8125rem] font-semibold whitespace-nowrap text-slate-800">
      {icon}
      {children}
    </span>
  );
}

// ——— The guides ——————————————————————————————————————————————————————————

type Step = { icon: React.ReactNode; title: React.ReactNode; hint?: React.ReactNode };

const OPEN_FROM_HOME: Step = {
  icon: <AppTile className="h-7 w-7" />,
  title: "Åbn Swingkings fra hjemmeskærmen",
  hint: "Log ind dér én gang, så er du klar. Appen husker dig.",
};

const iosAdd: Step[] = [
  {
    icon: <AddSquareIcon />,
    title: (
      <>
        Vælg <Chip icon={<AddSquareIcon className="h-4 w-4" />}>Føj til hjemmeskærm</Chip>
      </>
    ),
    hint: (
      <>
        Rul lidt ned i listen. Kan du ikke se den, så tryk på <Chip>Vis flere</Chip>
      </>
    ),
  },
  {
    icon: <CheckIcon />,
    title: (
      <>
        Tryk <Chip>Tilføj</Chip> øverst til højre
      </>
    ),
    hint: "Lad “Åbn som webapp” være slået til, hvis du bliver spurgt.",
  },
  OPEN_FROM_HOME,
];

type GuideText = { title: string; intro?: string; steps: Step[] };

/** Safari on an iPhone, as it looks on iOS 26 and as it looked before (`iosSafariLook`). */
const IOS_SAFARI: Record<IosSafariLook, GuideText> = {
  "ios-26": {
    title: "Hent appen på din iPhone",
    intro: "Det tager under et minut. Følg trinene her i Safari:",
    steps: [
      {
        icon: <DotsIcon />,
        title: (
          <>
            Tryk på <Chip icon={<DotsIcon className="h-4 w-4" />}>Mere</Chip> ved adressefeltet
          </>
        ),
        hint: "De tre prikker nederst til højre. Har du adressefeltet øverst, sidder de dér.",
      },
      {
        icon: <ShareIcon />,
        title: (
          <>
            Vælg <Chip icon={<ShareIcon className="h-4 w-4" />}>Del</Chip>
          </>
        ),
      },
      {
        icon: <AddSquareIcon />,
        title: (
          <>
            Vælg <Chip icon={<AddSquareIcon className="h-4 w-4" />}>Føj til hjemmeskærm</Chip>
          </>
        ),
        hint: (
          <>
            Kan du ikke se den, så tryk på <Chip>Vis flere</Chip> og find den dér.
          </>
        ),
      },
      {
        icon: <CheckIcon />,
        title: (
          <>
            Lad <Chip>Åbn som webapp</Chip> være slået til, og tryk <Chip>Tilføj</Chip>
          </>
        ),
      },
      OPEN_FROM_HOME,
    ],
  },
  "ios-18": {
    title: "Hent appen på din iPhone",
    intro: "Det tager under et minut. Følg de fire trin her i Safari:",
    steps: [
      {
        icon: <ShareIcon />,
        title: (
          <>
            Tryk på <Chip icon={<ShareIcon className="h-4 w-4" />}>Del</Chip> i bjælken nederst
          </>
        ),
        hint: "Ser du ikke bjælken, så rul lidt op på siden. Har du adressefeltet øverst, sidder Del ved siden af det.",
      },
      {
        icon: <AddSquareIcon />,
        title: (
          <>
            Vælg <Chip icon={<AddSquareIcon className="h-4 w-4" />}>Føj til hjemmeskærm</Chip>
          </>
        ),
        hint: "Rul lidt ned i listen, under de andre apps.",
      },
      {
        icon: <CheckIcon />,
        title: (
          <>
            Tryk <Chip>Tilføj</Chip> øverst til højre
          </>
        ),
      },
      OPEN_FROM_HOME,
    ],
  },
};

/** The other look's steps, behind "Ser det anderledes ud?", for when the guess is wrong. */
const OTHER_LOOK: Record<IosSafariLook, { look: IosSafariLook; label: string }> = {
  "ios-26": { look: "ios-18", label: "Vis trinene for iOS 18 og ældre" },
  "ios-18": { look: "ios-26", label: "Vis trinene for iOS 26" },
};

const GUIDES: Record<Guide, GuideText> = {
  "ios-safari": IOS_SAFARI["ios-26"],
  "ios-chrome": {
    title: "Hent appen på din iPhone",
    intro: "Det tager under et minut. Følg de fire trin her i Chrome:",
    steps: [
      {
        icon: <ShareIcon />,
        title: (
          <>
            Tryk på <Chip icon={<ShareIcon className="h-4 w-4" />}>Del</Chip> i adressefeltet
          </>
        ),
        hint: "Øverst til højre, ved siden af webadressen.",
      },
      ...iosAdd,
    ],
  },
  "ios-other": {
    title: "Hent appen på din iPhone",
    intro: "Det går nemmest i Safari, men kan også lade sig gøre her:",
    steps: [
      {
        icon: <ShareIcon />,
        title: (
          <>
            Find <Chip icon={<ShareIcon className="h-4 w-4" />}>Del</Chip> i browserens menu
          </>
        ),
        hint: "Ofte bag de tre prikker eller streger i et af hjørnerne.",
      },
      ...iosAdd,
    ],
  },
  "in-app": {
    title: "Åbn siden i din browser",
    intro: "Du er inde i en anden app (fx Facebook eller Instagram), og herfra kan Swingkings ikke lægges på hjemmeskærmen.",
    steps: [
      {
        icon: <DotsIcon />,
        title: (
          <>
            Tryk på <Chip icon={<DotsIcon className="h-4 w-4" />}>…</Chip> i et af hjørnerne
          </>
        ),
        hint: "Eller kopiér linket nedenfor og sæt det ind i Safari eller Chrome.",
      },
      {
        icon: <ShareIcon />,
        title: (
          <>
            Vælg <Chip>Åbn i browser</Chip>
          </>
        ),
        hint: "Den kan også hedde “Åbn i Safari” eller “Åbn i Chrome”.",
      },
      {
        icon: <DownloadIcon />,
        title: (
          <>
            Tryk <Chip>Hent appen</Chip> igen dér
          </>
        ),
      },
    ],
  },
  "android-chrome": {
    title: "Hent appen på din telefon",
    intro: "Chrome viste ikke installationen af sig selv. Sådan gør du i stedet:",
    steps: [
      {
        icon: <DotsIcon vertical />,
        title: (
          <>
            Tryk på <Chip icon={<DotsIcon vertical className="h-4 w-4" />}>Menu</Chip> øverst til højre
          </>
        ),
      },
      {
        icon: <AddSquareIcon />,
        title: (
          <>
            Vælg <Chip>Installér app</Chip> eller <Chip>Føj til startskærm</Chip>
          </>
        ),
      },
      {
        icon: <CheckIcon />,
        title: (
          <>
            Tryk <Chip>Installér</Chip>
          </>
        ),
      },
      OPEN_FROM_HOME,
    ],
  },
  "android-samsung": {
    title: "Hent appen på din telefon",
    steps: [
      {
        icon: <MenuIcon />,
        title: (
          <>
            Tryk på <Chip icon={<MenuIcon className="h-4 w-4" />}>Menu</Chip> nederst til højre
          </>
        ),
      },
      {
        icon: <AddSquareIcon />,
        title: (
          <>
            Vælg <Chip>Tilføj side til</Chip> og så <Chip>Startskærm</Chip>
          </>
        ),
      },
      {
        icon: <CheckIcon />,
        title: (
          <>
            Tryk <Chip>Tilføj</Chip>
          </>
        ),
      },
      OPEN_FROM_HOME,
    ],
  },
  "android-firefox": {
    title: "Hent appen på din telefon",
    steps: [
      {
        icon: <DotsIcon vertical />,
        title: (
          <>
            Tryk på <Chip icon={<DotsIcon vertical className="h-4 w-4" />}>Menu</Chip>
          </>
        ),
      },
      {
        icon: <AddSquareIcon />,
        title: (
          <>
            Vælg <Chip>Installér</Chip> eller <Chip>Føj til startskærm</Chip>
          </>
        ),
      },
      OPEN_FROM_HOME,
    ],
  },
  "android-other": {
    title: "Hent appen på din telefon",
    intro: "Det går nemmest i Chrome, men de fleste browsere kan det:",
    steps: [
      {
        icon: <DotsIcon vertical />,
        title: "Åbn browserens menu",
        hint: "Tre prikker eller streger, oftest øverst eller nederst til højre.",
      },
      {
        icon: <AddSquareIcon />,
        title: (
          <>
            Vælg <Chip>Installér app</Chip> eller <Chip>Føj til startskærm</Chip>
          </>
        ),
      },
      OPEN_FROM_HOME,
    ],
  },
  desktop: {
    title: "Hent appen på din telefon",
    intro: "Swingkings er lavet til mobilen. Åbn adressen her på din telefon og tryk “Hent appen”:",
    steps: [],
  },
};

/** The address to copy by hand: the site's own, or (`page`) this very page, an invitation's token and all. */
function CopyLink({ page = false }: { page?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [url, setUrl] = useState("");
  useEffect(() => {
    setUrl(page ? window.location.href : window.location.origin);
  }, [page]);
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5 pl-3">
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700">{url.replace(/^https?:\/\//, "")}</span>
      <Button
        variant="secondary"
        className="shrink-0"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          } catch {
            /* the address is right there to copy by hand */
          }
        }}
      >
        {copied ? "Kopieret ✓" : "Kopiér link"}
      </Button>
    </div>
  );
}

function InstallGuide({
  open,
  onClose,
  guide,
  onDone,
  oneTap,
}: {
  open: boolean;
  onClose: () => void;
  guide: Guide;
  /** "Jeg har gjort det": an iPhone never tells us, so we take their word for it. */
  onDone?: () => void;
  /** Chrome's prompt arrived while the guide was open: install with one tap after all. */
  oneTap?: () => void;
}) {
  // Safari on an iPhone: the steps for how it looks on this phone, the other look on request.
  const [look, setLook] = useState<IosSafariLook>("ios-26");
  useEffect(() => {
    setLook(iosSafariLook(navigator.userAgent));
  }, []);
  const safari = guide === "ios-safari";
  const { title, intro, steps } = safari ? IOS_SAFARI[look] : GUIDES[guide];
  const showLink = guide === "in-app" || guide === "desktop";
  return (
    <Modal open={open} onClose={onClose} title={title} size="drawer">
      <ModalBody className="space-y-5">
        {oneTap ? (
          <div className="animate-pop space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
            <p className="text-sm font-medium text-emerald-900">Nu er din telefon klar. Det klares med ét tryk:</p>
            <Button className="w-full rounded-2xl py-3.5 text-base font-semibold shadow-md" onClick={oneTap}>
              <DownloadIcon />
              Installér nu
            </Button>
          </div>
        ) : (
          intro && <p className="text-sm text-slate-600">{intro}</p>
        )}
        {steps.length > 0 && (
          <ol key={safari ? look : guide} className="space-y-2.5">
            {steps.map((step, index) => (
              <li
                key={index}
                className="animate-row-in flex gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm"
                style={{ animationDelay: `${80 + index * 70}ms`, animationFillMode: "both" }}
              >
                <div className="relative shrink-0">
                  <div className="accent-tint-bg flex h-11 w-11 items-center justify-center rounded-xl text-[var(--accent-text)]">
                    {step.icon}
                  </div>
                  <span className="absolute -top-1.5 -left-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-[0.6875rem] font-bold text-white ring-2 ring-white">
                    {index + 1}
                  </span>
                </div>
                <div className="min-w-0 flex-1 self-center">
                  <p className="text-[0.9375rem] leading-[1.6rem] font-semibold text-slate-900">{step.title}</p>
                  {step.hint && <p className="mt-0.5 text-sm leading-[1.4rem] text-slate-500">{step.hint}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
        {safari && (
          <div className="rounded-2xl bg-slate-50 px-3 py-2 text-center text-sm text-slate-600">
            Ser det anderledes ud?{" "}
            <button
              type="button"
              onClick={() => setLook(OTHER_LOOK[look].look)}
              className="press-text tap-inline font-semibold text-[var(--accent-text)] underline"
            >
              {OTHER_LOOK[look].label}
            </button>
          </div>
        )}
        {showLink && <CopyLink />}
        {guide.startsWith("android-") && (
          <p className="text-center text-xs text-slate-500">Har du allerede appen? Så find Swingkings på din startskærm.</p>
        )}
      </ModalBody>
      <ModalFooter>
        {onDone && isIosGuide(guide) ? (
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1 py-3" onClick={onClose}>
              Senere
            </Button>
            <Button
              className="flex-[2] py-3"
              onClick={() => {
                onDone();
                onClose();
              }}
            >
              <CheckIcon className="h-4 w-4" />
              Jeg har gjort det
            </Button>
          </div>
        ) : (
          <Button variant="secondary" className="w-full py-3" onClick={onClose}>
            Luk
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
}

// ——— The button ——————————————————————————————————————————————————————————

/**
 * "Hent appen". Android: Chrome's own prompt when it has one, the guide when not.
 * iPhone: the guide.
 */
function InstallButton({
  serverGuide,
  size = "large",
  variant = "primary",
  className = "",
  onInstalled,
}: {
  serverGuide?: Guide;
  size?: "large" | "normal";
  variant?: "primary" | "secondary";
  className?: string;
  onInstalled?: () => void;
}) {
  const install = useInstall(serverGuide);
  const [guideOpen, setGuideOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function prompt() {
    setBusy(true);
    try {
      if ((await install.prompt()) === "accepted") {
        setGuideOpen(false);
        onInstalled?.();
      }
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (install.canPrompt) return prompt();
    // On Android Chrome may not have offered its prompt yet: give it a moment.
    if (install.guide.startsWith("android-") && install.guide !== "android-firefox") {
      setBusy(true);
      const ready = await waitForPrompt(2500);
      setBusy(false);
      if (ready) return prompt();
    }
    setGuideOpen(true);
  }

  return (
    <>
      <Button
        variant={variant}
        onClick={start}
        disabled={busy}
        className={`${size === "large" ? "w-full rounded-2xl py-3.5 text-base font-semibold shadow-md" : ""} ${className}`}
      >
        {busy ? (
          <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <DownloadIcon className={size === "large" ? "h-5 w-5" : "h-4 w-4"} />
        )}
        {busy ? "Et øjeblik…" : "Hent appen"}
      </Button>
      <InstallGuide
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        guide={install.guide}
        oneTap={install.canPrompt ? prompt : undefined}
        onDone={() => {
          install.markInstalled();
          onInstalled?.();
        }}
      />
    </>
  );
}

function Benefit({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-sm text-slate-700">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
        <CheckIcon className="h-3 w-3" />
      </span>
      {children}
    </li>
  );
}

function Pitch() {
  return (
    <ul className="space-y-2.5">
      <Benefit>Ligger på hjemmeskærmen og åbner som en rigtig app</Benefit>
      <Benefit>Besked med det samme om bøder, opgaver og chat</Benefit>
    </ul>
  );
}

function Installed() {
  return (
    <div className="animate-pop space-y-3 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
        <CheckIcon className="h-7 w-7" />
      </div>
      <p className="font-display text-xl">Appen er på vej!</p>
      <p className="text-sm text-slate-600">Find Swingkings på din hjemmeskærm og log ind dér.</p>
    </div>
  );
}

// ——— "Fortsæt uden" ——————————————————————————————————————————————————————

/**
 * A way past that is no way past: on a phone the app is only used installed, so
 * "Fortsæt uden appen" only shows who says no.
 */
function ContinueWithout() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="press-button mx-auto block w-fit rounded-xl px-3 py-2 text-sm font-medium text-slate-500 hover:text-slate-900"
      >
        Fortsæt uden appen →
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Glem det!" size="drawer">
        <ModalBody className="space-y-4 text-center">
          <Image
            src="/glem-det.jpg"
            alt=""
            width={600}
            height={1336}
            className="animate-pop mx-auto h-[50vh] w-auto max-w-full rounded-2xl object-cover shadow-md"
          />
          <p className="font-display text-2xl leading-tight">Glem det! Få den nu bare downloaded.</p>
        </ModalBody>
        <ModalFooter>
          <Button className="w-full py-3" onClick={() => setOpen(false)}>
            Okay, okay… jeg henter den
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );
}

// ——— After login —————————————————————————————————————————————————————————

/** Whether to make the offer at all on this browser right now. */
function wanted(install: ReturnType<typeof useInstall>) {
  return install.ready && !install.installed && (isPhone(install.guide) || install.canPrompt);
}

/**
 * In the login and invite forms: where to land once logged in. The browser knows whether
 * the app is already on this phone (or this is the app); the server does not.
 */
export function AfterLoginField() {
  const install = useInstall();
  const offer = install.ready && !install.installed && isPhone(install.guide);
  return <input type="hidden" name="next" value={offer ? "/hent-appen" : "/oversigt"} />;
}

/** `/hent-appen`: the first thing after logging in on a phone without the app. */
export function InstallWelcome({ firstName, serverGuide }: { firstName: string; serverGuide: Guide }) {
  const install = useInstall(serverGuide);
  const router = useRouter();
  const [done, setDone] = useState(false);

  // Opened inside the app after all: nothing to offer here.
  useEffect(() => {
    if (install.ready && install.standalone) router.replace("/oversigt");
  }, [install.ready, install.standalone, router]);

  return (
    <div className="animate-page-in space-y-5">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        {done ? (
          <Installed />
        ) : (
          <>
            <p className="mb-4 font-display text-xl leading-tight">Hent Swingkings på din telefon</p>
            <Pitch />
            <div className="mt-5">
              <OpenOrInstall serverGuide={serverGuide} onInstalled={() => setDone(true)} />
            </div>
            {isIosGuide(install.guide) && (
              <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                På iPhone skal du logge ind én gang til, når du åbner appen første gang.
              </p>
            )}
          </>
        )}
      </div>
      {/* On a phone the app is only used from the home screen: the way past is a joke. */}
      {install.ready && isPhone(install.guide) && !done && <ContinueWithout />}
      {install.ready && !isPhone(install.guide) && (
        <Link
          href="/oversigt"
          // Passed over just now: the overview's card need not ask again straight away.
          onClick={() => !done && install.putOff()}
          className="press-button mx-auto block w-fit rounded-xl px-3 py-2 text-sm font-medium text-slate-500 hover:text-slate-900"
        >
          {done ? "Fortsæt i browseren →" : `Fortsæt til holdet, ${firstName} →`}
        </Link>
      )}
    </div>
  );
}

/** On the overview until the app is on the phone or put off for a few days. */
export function InstallCard() {
  const install = useInstall();
  const [hidden, setHidden] = useState(false);
  if (hidden || !wanted(install) || install.later) return null;
  return (
    <div className="animate-row-in flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--accent-line)] bg-white p-4 shadow-sm">
      <AppTile className="h-11 w-11" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-slate-900">Få Swingkings på hjemmeskærmen</p>
        <p className="text-sm text-slate-500">Åbner som en app og giver besked om bøder og opgaver.</p>
      </div>
      <div className="flex w-full gap-2 sm:w-auto">
        <button
          type="button"
          onClick={() => {
            install.putOff();
            setHidden(true);
          }}
          className="press-button rounded-xl px-3 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100"
        >
          Senere
        </button>
        <InstallButton size="normal" className="flex-1 sm:flex-none" onInstalled={() => setHidden(true)} />
      </div>
    </div>
  );
}

/** On the profile, always: the way back to the guide, or word that this is the app. */
export function InstallSection() {
  const install = useInstall();
  if (!install.ready) return null;
  if (install.standalone) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600 shadow-sm">
        <AppTile className="h-9 w-9" />
        Du bruger Swingkings som app. Godt gået! 🎉
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
      <AppTile className="h-9 w-9" />
      <p className="min-w-0 flex-1 text-slate-600">
        {install.installed ? "Appen ligger på din telefon. Åbn den fra hjemmeskærmen." : "Læg Swingkings på hjemmeskærmen som en app."}
      </p>
      <InstallButton size="normal" variant={install.installed ? "secondary" : "primary"} />
    </div>
  );
}

// ——— The right browser and the gate ———————————————————————————————————————

const BROWSER_NAME: Record<RightBrowser, string> = { safari: "Safari", chrome: "Chrome" };

/** The browser to move to, read in the browser itself. */
function useRightBrowser() {
  const [browser, setBrowser] = useState<RightBrowser | null>(null);
  useEffect(() => {
    setBrowser(rightBrowserFor(navigator.userAgent, navigator.maxTouchPoints));
  }, []);
  return browser;
}

/**
 * "Åbn i Safari" / "Åbn i Chrome": a page of ours in the phone's own browser, with one
 * press. `path` is where to land there; by default the page we are on.
 */
function OpenInRightBrowser({ browser, path, plain = false }: { browser: RightBrowser; path?: string; plain?: boolean }) {
  const [href, setHref] = useState<string | undefined>(undefined);
  useEffect(() => {
    setHref(openInHref(new URL(path ?? window.location.href, window.location.href).href, browser));
  }, [browser, path]);
  const name = BROWSER_NAME[browser];
  const button = (
    <a href={href} className={buttonClass("primary", "w-full rounded-2xl py-3.5 text-base font-semibold shadow-md")}>
      Åbn i {name}
    </a>
  );
  if (plain) return button;
  return (
    <div className="space-y-3">
      {button}
      <p className="text-center text-xs text-slate-500">
        Swingkings hentes fra {name}. Sker der ikke noget, så kopiér linket og sæt det ind i {name}:
      </p>
      <CopyLink page={!path} />
    </div>
  );
}

/** Over the login and invitation forms when they are opened in a browser that may stay. */
function WrongBrowserNotice({ browser }: { browser: RightBrowser }) {
  return (
    <div role="note" className="animate-pop mb-4 space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <p className="text-sm font-medium text-amber-900">
        Du er ikke i {BROWSER_NAME[browser]}. Åbn siden dér, så du kan hente appen bagefter.
      </p>
      <OpenInRightBrowser browser={browser} />
    </div>
  );
}

type Move = { must: RightBrowser | null; may: RightBrowser | null; app: string | null };

function moveFor(ua: string, maxTouchPoints = 0): Move {
  return {
    must: mustMoveFrom(ua, maxTouchPoints),
    may: rightBrowserFor(ua, maxTouchPoints),
    app: inAppName(ua),
  };
}

/** Where to go, and why: the server's reading of the user agent first, the browser's own once it runs. */
function useMove(serverUa: string) {
  const [move, setMove] = useState<Move>(() => moveFor(serverUa));
  useEffect(() => {
    setMove(moveFor(navigator.userAgent, navigator.maxTouchPoints));
  }, []);
  return move;
}

/** A step for when the button does nothing: the app's own menu. */
function ByHand({ number, children }: { number: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-sm text-slate-700">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-bold text-white">
        {number}
      </span>
      <span className="pt-0.5">{children}</span>
    </li>
  );
}

/**
 * In place of the login and invitation forms where Swingkings cannot be used (`mustMoveFrom`):
 * Messenger, Facebook, Instagram. The page tries once by itself to open in the
 * right browser, then waits for the press; the app's own menu and the link are the way
 * when neither works.
 */
function MoveFirst({ browser, app }: { browser: RightBrowser; app: string | null }) {
  const name = BROWSER_NAME[browser];
  useEffect(() => {
    // Once per page in this tab: if the phone sends them back here, the button is it.
    const key = `swingkings:moved:${window.location.pathname}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    window.location.href = openInHref(window.location.href, browser);
  }, [browser]);
  return (
    <div role="region" aria-label={`Åbn i ${name}`} className="animate-pop space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="space-y-2">
        <p className="font-display text-xl leading-tight">Åbn siden i {name}</p>
        <p className="text-sm text-slate-600">
          Du er inde i {app ?? "en anden app"}, og herfra kan Swingkings ikke hentes. Det klares i {name}, så tryk her:
        </p>
      </div>
      <OpenInRightBrowser browser={browser} plain />
      <div className="space-y-3 border-t border-slate-100 pt-4">
        <p className="text-sm font-semibold text-slate-900">Sker der ikke noget?</p>
        <ol className="space-y-2.5">
          <ByHand number={1}>
            Tryk på <Chip icon={<DotsIcon vertical={browser === "chrome"} className="h-4 w-4" />}>Menu</Chip>{" "}
            {browser === "chrome" ? "øverst til højre" : "nederst eller øverst til højre"}
          </ByHand>
          <ByHand number={2}>
            Vælg <Chip>Åbn i {browser === "chrome" ? "Chrome" : "Safari"}</Chip> eller{" "}
            <Chip>Åbn i ekstern browser</Chip>
          </ByHand>
        </ol>
        <CopyLink page />
      </div>
    </div>
  );
}

/**
 * The login and invitation forms, behind the right browser: only the way out where
 * Swingkings cannot be used here, a notice above the form where it merely should not.
 */
export function RightBrowserFirst({ serverUa, children }: { serverUa: string; children: React.ReactNode }) {
  const { must, may, app } = useMove(serverUa);
  if (must) return <MoveFirst browser={must} app={app} />;
  return (
    <>
      {may && <WrongBrowserNotice browser={may} />}
      {children}
    </>
  );
}

/**
 * "Hent appen" where this is the right browser; else first the way over to it, with
 * installing from here as the second choice where this browser can install at all.
 */
function InstallOrMove({ serverGuide, onInstalled }: { serverGuide?: Guide; onInstalled?: () => void }) {
  const browser = useRightBrowser();
  const install = useInstall(serverGuide);
  if (!browser) return <InstallButton serverGuide={serverGuide} onInstalled={onInstalled} />;
  return (
    <div className="space-y-3">
      <OpenInRightBrowser browser={browser} path="/hent-appen" />
      {install.guide !== "in-app" && (
        <InstallButton serverGuide={serverGuide} variant="secondary" size="normal" className="w-full py-3" onInstalled={onInstalled} />
      )}
    </div>
  );
}

/**
 * Where Chrome on Android says the app is already on this phone (`getInstalledRelatedApps`):
 * "Åbn appen", a plain link to our own front page, which Android hands to the installed
 * app. Should it stay in the tab, the steps under it say where else the app is.
 * iPhones cannot tell, so there it stays "Hent appen".
 */
function OpenOrInstall({ serverGuide, onInstalled }: { serverGuide?: Guide; onInstalled?: () => void }) {
  const onPhone = useAppOnPhone();
  // The whole address, as a link from anywhere else would be: a page load, never Next's own
  // navigation inside the tab, which Android would not see.
  const [href, setHref] = useState<string | undefined>(undefined);
  useEffect(() => {
    setHref(`${window.location.origin}/`);
  }, []);
  if (!onPhone) return <InstallOrMove serverGuide={serverGuide} onInstalled={onInstalled} />;
  return (
    <div className="space-y-3">
      <a href={href} className={buttonClass("primary", "w-full rounded-2xl py-3.5 text-base font-semibold shadow-md")}>
        Åbn appen
      </a>
      <div role="note" aria-label="Appen er på din telefon" className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
        <p className="text-sm font-semibold text-slate-900">Åbner den ikke?</p>
        <ol className="space-y-2.5">
          <ByHand number={1}>
            Find <Chip>Swingkings</Chip> på din startskærm, og åbn den dér
          </ByHand>
          <ByHand number={2}>
            Eller tryk på <Chip icon={<DotsIcon vertical className="h-4 w-4" />}>Menu</Chip> øverst til højre her i Chrome, og
            vælg <Chip>Åbn i app</Chip>
          </ByHand>
        </ol>
      </div>
    </div>
  );
}

/**
 * In place of the app on a phone that has not opened it from the home screen: CSS shows it
 * (`.app-gate`) and hides the app (`.app-shell`). No way past but logging out.
 */
export function AppGate({ firstName, serverGuide }: { firstName: string; serverGuide: Guide }) {
  const install = useInstall(serverGuide);
  const [done, setDone] = useState(false);
  return (
    <main className="app-gate mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-8">
      <div className="mb-5 text-center">
        <Image src="/logo.png" alt="" width={512} height={512} priority className="mx-auto mb-3 h-16 w-16 drop-shadow-md" />
        <h1 className="text-3xl">Hej {firstName}!</h1>
        <p className="mt-1 text-sm text-slate-500">Swingkings bruges som app på telefonen.</p>
      </div>
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        {done ? (
          <Installed />
        ) : (
          <>
            <p className="mb-4 font-display text-xl leading-tight">Hent Swingkings på din telefon</p>
            <Pitch />
            <div className="mt-5">
              <OpenOrInstall serverGuide={serverGuide} onInstalled={() => setDone(true)} />
            </div>
            {!install.installed && isIosGuide(install.guide) && (
              <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                På iPhone skal du logge ind én gang til, når du åbner appen første gang.
              </p>
            )}
          </>
        )}
      </div>
      {!done && (
        <div className="mt-4">
          <ContinueWithout />
        </div>
      )}
      <div className="mt-2 flex justify-center">
        <LogoutButton className="px-3 py-2 text-sm font-medium text-slate-500 hover:text-slate-900" />
      </div>
    </main>
  );
}
