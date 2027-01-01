# Swingkings

A football team's app: fine box (bødekasse), task distribution tied to DBU KampKlar
matches, team chat and a photo feed. Next.js 15, Prisma/Postgres, Tailwind, Web Push,
Supabase Realtime, Vercel. Danish UI only.

**This app shares nothing with any other app**: its own repository, database, Supabase
project, Vercel project, secrets (`AUTH_SECRET`, VAPID keys, `CRON_SECRET`), session cookie
(`swingkings_session`) and Realtime channels (`team:<id>`). Never point it at another app's
database or reuse another app's keys, and never import code from another repository.

## Commands

```bash
npm run dev            # dev server
npm run verify         # lint + types + schema drift check + all tests + browser tests
npm test               # vitest: unit (no DB) + integration (real Postgres, <db>_test)
npm run e2e            # Playwright: builds, serves on :3210 against <db>_e2e, drives Chromium
npx playwright test e2e/x.spec.ts   # one spec, once `npm run e2e:build` has built
npm run db:migrate     # new migration after a schema change
npm run db:demo        # demo team for screenshots (mads@demo.swingkings.dk / demo-password); -- --remove deletes it
                       # in production: "Opret testhold" / "Slet testhold" on /admin/testdata (super admin)
```

In a bare cloud container the browser suite uses the container's own Chromium
(`playwright.config.ts`). For the database: `service postgresql start`, set the postgres password, and point
`DATABASE_URL`/`DIRECT_URL` at it.

## Tests gate everything — nothing new without one

**Every change ships with its tests, in the same commit.** A new or changed action, lib
module, API route or page is not done until a test shows it working and shows it refusing
what it should refuse (wrong team, wrong role, bad input). `tests/unit/test-coverage.test.ts`
enforces the floor: every file in `src/lib`, `src/app/actions` and `src/app/api` must be
imported by a test, and every page must be opened by a spec in `e2e/` — a new file without
one fails by name, and that test runs in the Vercel build. `EXEMPT` there takes a reason.

- **Unit** (`tests/unit`): pure code, no database. Runs in `npm run build`, so it gates deploys.
- **Integration** (`tests/integration`): the real actions and routes against Postgres
  (`<db>_test`, truncated before each test, refused unless the name ends in `_test`).
  `tests/integration/setup.ts` mocks `cookies`, `headers`, `redirect`, `notFound`,
  `revalidatePath`, React's `cache` and `after()` — `runAfter()` drains what `after()`
  queued. Use `tests/helpers/factories.ts` (`makeSquad`, `signIn`, `formData`, …) and
  `tests/helpers/expect.ts` (`expectDenied`, `expectRedirect`, …). Every action test covers
  another team's id ("not found") and the role that may not do it (`expectDenied`).
- **Browser** (`e2e/`, Playwright): a production build on port 3210 against `<db>_e2e`, one
  worker, the database truncated before each test. `loginAs` puts a session cookie straight
  in; `auth.spec.ts` drives the real login form. Query by role and label as a person would.
  The confirmation drawer and the colour radios (`sr-only`) need the label or the dialog.
- **A flaky test is worse than no test: fix the race, do not add a timeout.** CI refuses
  `.only` in both suites.
- **Never pipe a suite whose exit code you are asking about** (`| tail` reports `tail`'s).
- CI (`.github/workflows/test.yml`) runs the checks and the browser suite side by side;
  `Lint, types and tests` is green only when both are.

## Rules

- **Team-scoped data goes through `teamDb(teamId)`** (`src/lib/team-db.ts`), which stamps
  and filters `teamId` on every model that has the column, and refuses models that read
  like a team's but carry no `teamId` (`TaskAssignee`, `PostLike`, `PostComment`, `User`).
  A new model must be classified there or `tests/unit/team-scoping.test.ts` fails. Lint
  rejects `prisma.<teamModel>` in pages, components and actions (`tests/unit/lint-rules.test.ts`).
  Use `prisma` directly only where crossing teams is the point (cron, admin, a club's rows
  reached through `club-reach.ts`) — say so in a comment; in an action that is
  `// eslint-disable-next-line no-restricted-syntax -- <why>`. Creates still pass
  `teamId: user.teamId` explicitly so the types are satisfied.
- **Permissions are per team** (`src/lib/access.ts`). Roles: PLAYER (everything day to
  day: activities, tasks, giving fines, challenges, posts, polls), TREASURER =
  bødekasseformand (`canManageFines`: the catalogue, deleting others' fines, marking
  fines paid, withdrawing others' challenges), ADMIN (`canAdministerTeam`: team settings, members, roles, invitation links, standard jobs,
  moderation), and one SUPER_ADMIN on the installation (a partial unique index allows only
  one). A fine is deleted by its giver or `canManageFines` (`canDeleteFine`). Never ask
  "the team on screen" alone.
- **Clubs** (`Club`, `Team.clubId`, `src/lib/clubs.ts`): the super admin makes a club ("+"
  on /admin), makes its teams and names its club admins (`ClubAdmin`, `canAdministerClub`)
  on its page, `/admin/klubber/<id>` — a club admin always plays on one of its teams
  (`pruneClubAdmins` ends the role otherwise). **A team always has a club**: `createTeam`
  requires `clubId`, `setTeamClubAction` only moves a team to another, and `deleteClub`
  refuses while the club has teams. The column stays nullable for the test team and teams
  from before clubs, which the Hold tab on /admin shows "Uden klub" and puts in one.
  /admin's tabs (Klubber, Hold, Statistik, Klublogoer, Testdata) are `AdminScreen`, a club's
  (Hold, Klubadmins, Indstillinger) `ClubAdminScreen`, each drawn by its layout.
  A club admin writes club posts (`createClubPost`) and makes club activities
  (`saveClubActivity`) on `/klub`, each for the teams ticked: a `Post`/`Match`/`Poll` with
  `clubId` and **no `teamId`** (a CHECK allows exactly one), shown to the teams in its
  `PostTeam`/`MatchTeam` rows. `teamDb` never finds those rows; what a team *sees* is read
  through `src/lib/club-reach.ts` (`reachDb`, `postsSeenBy`, `findActivitySeenBy`, …), and
  everybody on those teams comments, reacts, votes and signs up on the same row (each
  comment/sign-up/reaction carries the writer's own team). A club activity's jobs, fines and
  challenges are each team's own. A club post/poll is pinned, edited, closed and deleted by
  its author or the club's admins (`canChangePost`), never a team's admins. Notify across
  teams with `notifyAcross`/`notifyEverybodyOn` (each person once, on the first of the teams
  they joined) and nudge every team with `announceTo`. A club sees nothing of a team's own
  life. Taking a team off a club activity, or out of the club, deletes that team's
  sign-ups, comments and jobs on it (`unshareActivity`, `setTeamClub`).
- **Every action** that reads input takes `(prev, formData)` and returns `ActionResult`;
  records referenced by id are looked up through `teamDb`, so another team's id is "not found".
- **A fine is always from the catalogue** (`giveFine` requires `fineTypeId`): its name and
  number of fines are the `FineType`'s, never written freely or chosen by the giver, and a
  `reason`/`units` in the form is not read. It takes several `fineTypeId`s too (a player's
  page offers it, `severalFines`): each is given to every player chosen, with one notice per
  player naming them all.
- **A shirt number** (`TeamMember.shirtNumber`, per team) is set by the player under Profil
  (`updateProfile`, the team on screen) or by an admin in the member dialog.
- **A challenge names no match**: the report asks who, who won, what and the stake.
- **Players are chosen with `PlayerSelect`** (`src/components/player-select.tsx`) everywhere
  a form picks people — a fine, a job's assignees, a notice's recipients, a poll's roster.
  It is the app's own `MultiSelect` (`src/components/select.tsx`, the multi-choice twin of
  `Select`), posted as one `name` field per player; in e2e, `chooseMany` drives it.
- **What a press made is shown arriving** (`src/components/fresh.tsx`): `giveFine`,
  `createChallenge` and an approving `moveChallenge` return the ids in `ActionResult.created`,
  and the dialog's `onDone` hands them to `useShowFresh(result, href)`. A fine given on an
  activity or a player's page stays there: that page's own fines tab slides in
  (`GiveFineDialog`'s `showIn`). Given in the fine box, or moved by an approval, fines go to
  its history — slid to when on screen, else opened — and so does a reported challenge
  (`challenge:<id>` on its row; from a player's page, that page's fines tab).
  `FreshPulse` (in the app layout) pulses each row (`data-fresh`) once
  it is in view. The page moves only after
  `sheetsSettled()`, or the closing sheet's `history.back()` lands after it and undoes it.
- **Money**: a `Fine` copies `units` and `unitPriceKr` when given — never recompute from the
  current catalogue or price. A fine stands all season and is never cleared one by one: a
  player owes the sum of their fines (`balances` in `src/lib/money.ts`), never below zero.
  There is no credit and no part payment — a player has paid all of it or none of it.
- **Paying the fines** happens once, at the end of the season: an admin opens the box for
  payment (`setFinePayment`, "Åbn for betaling" under Holdindstillinger → Betaling, or the
  season guide), which sets `Team.finePaymentOpenedAt` and tells everybody what they owe.
  While it is open, "Betal" shows on your own page, and `giveFine`, `createChallenge` and
  `settleChallenge` refuse (`PAYMENT_OPEN`), so the sums stand still. The treasurer marks a
  player paid (`markFinesPaid` → `TeamMember.finesPaidAt`); nothing about the fines changes.
  It closes again only while nobody is marked paid, or with the new season.
- **MobilePay**: the team's box, its pay-in link `Team.mobilePayLink` (set by an admin, with
  `duesKr`). "Betal" (`PayLink`) opens it with `amount` in øre and `message` ("Bøder –
  Anna") filled in (`payLink`, `src/lib/pay.ts`). MobilePay Box has no API: nothing is
  marked paid by it — the treasurer still marks fines paid and an admin still ticks
  kontingent.
- **Seasons**: "Start ny sæson" (`startNewSeason`, admin, `/hold/saeson`) saves a `Season`
  summary (`summarizeSeason`, `src/lib/season.ts`), then deletes every fine and challenge,
  the activities that have taken place (their jobs and sign-ups go with them), done jobs
  with no activity and the invitation links, clears `TeamMember.duesPaidAt` (kontingent,
  marked by an admin in `updateMember`, seen by everybody) and `finesPaidAt`, and closes the
  box for payment. The summary keeps only totals, never who paid. All in one
  transaction guarded on `Team.seasonStartedAt`, so a double press ends it once. The
  KampKlar sync brings nothing back from before `seasonStartedAt`.
- **Challenges** are reported after they are played (winner, loser, stake) and go through
  when anybody but the reporter approves — or an admin, their own too — the only flow
  (`canMove` in `src/lib/challenges.ts`). They have no list or page of their own: one
  waiting stands in the history among the fines, and its sheet is fetched when it is
  opened (`loadChallengeDetails`), as a fine's is (`loadFineDetails`). A list reads only
  what its rows show (`fineHistory`, `challengeRowSelect`); a row names people by first
  name (`firstName`) beside their picture. Approving is `settleChallenge` (`src/lib/fines.ts`): the
  winner gets a fine with negative units, the loser one with positive, so the stake
  moves; capped at what the winner owes, guarded on status so a double press moves it
  once. A withdrawn challenge is deleted and shown nowhere: withdrawing one that waits
  (`moveChallenge` "cancel") deletes it, and deleting either fine of a settled one deletes
  both fines and the challenge. There is no CANCELLED status.
- **Activities** (aktiviteter, `/aktiviteter`) are `Match` rows — the model kept its name;
  `kind` says match, training or other. Every task belongs to one (new tasks always do;
  old rows may have `matchId` null). There is no tasks menu; `/kampe` and `/opgaver` redirect.
  Standard jobs are added with `addTemplatesToActivity` (ticked ids, or `"auto"`), copied
  from an earlier activity with `copyTasksFromActivity` (`src/lib/tasks.ts`).
- **Nobody takes a task themselves.** A place on one moves only by being handed over, or
  by the creator/admin editing the task.
- **Nobody ticks a task off.** A task is done once its activity's day is over (Copenhagen
  clock), one with no activity once its deadline's day is; `openTask()` / `isTaskOpen`
  (`src/lib/tasks.ts`) is the one meaning of "open" — counts, reminders, handovers, the
  season's summary. `Task.doneAt` is only what was ticked before, and still counts as done.
- **Giving a task away** (`offerTask`, `askInChat`, `answerHandover`, `withdrawHandover`):
  somebody on a task asks one teammate, or the whole team in the chat (`askInChat`: a
  `TaskHandover` with `inChat` and `toId` null, plus a `ChatMessage` whose `taskId` draws a
  link to the task), to take over their place. Nothing moves until somebody accepts on the
  task's page; accepting swaps the two `TaskAssignee` rows (and writes the taker into
  `toId`), guarded on status so a double press — or two people at once — moves it once.
  One open request per person per task (a partial unique index), chat or not. The
  `TaskHandover` rows stay as the task's history ("Historik" on `/opgaver/<id>`); being
  taken off the task withdraws an open request.
- **KampKlar** is read as the team's iCalendar export (`src/lib/ical.ts`,
  `src/lib/kampklar.ts`), fetched with `safeFetch`. It must be the team's link (`TeamActivities.ashx`); a person's own
  (`PersonTeamActivities.ashx`) carries no sign-ups and is refused (`isPersonalFeed`). Rows are matched by UID; hand-made
  activities are never touched by the sync. New future MATCH rows get the team's
  `TaskTemplate`s with `autoAdd`, distributed by `src/lib/distribution.ts` (fewest jobs in
  the last year first).
- **Invitations are links** (`src/lib/invite-links.ts`, `/join/<token>`): only the token's
  hash is stored, and a link carries no role — everybody joins as PLAYER. A place is taken
  only by `redeemInviteLink`, whose guarded update (`uses < maxUses`) makes the account in
  the same transaction. New accounts are also limited by `takeAttempt("signup")` (per
  address) and `takeAttempt("join-link")` (per link).
- **Accounts** (`src/lib/account.ts`): the app sends no mail, so a forgotten password is
  reset by an admin (`resetMemberPassword`, "Nulstil adgangskode" in the member menu): a
  temporary password shown once, every session ended, and `User.mustChangePassword` sends
  the next login to `/ny-adgangskode` (`setNewPassword`) — the app layout redirects there
  until it is done. The admin must administer every team the member is on, and only the
  super admin resets the super admin. Anybody deletes their own account under Profil
  (`deleteMyAccount`, password again), refused by `deletionBlocker` for the super admin,
  a team's last admin while others are on it, and fines owed and not marked paid (on any
  team, left or not). Their own content and pictures go; fines they gave stand with
  `issuedById` null ("Slettet bruger"). `/privatliv` says what is kept — keep it true.
  An admin deletes a player from the member menu (`deletePlayer` → `anonymizePlayer`), which
  is the other way round: the row stays as "Slettet spiller <n>" (`User.deletedNumber`) with
  the fines, posts and messages on it, while memberships, login, picture and push go. The
  admin must administer every team the player is on; never the super admin, oneself or a
  team's last admin.
- **`/api/health`** is for an uptime monitor: no login, `ok` or a 503 with `down`, never why.
- **Dates go through `src/lib/time.ts`** (Europe/Copenhagen). Tests run with `TZ=UTC`.
- **Polls** live on a feed post, and what is voted on is written in the post's own words
  (`readPollForm` refuses a poll with none); `Poll.question` is only kept on older polls. Rules are `src/lib/polls.ts`; writing a vote is `castVote`
  (`src/lib/voting.ts`); what reaches the browser is built by `pollView` (`src/lib/feed.ts`).
  An anonymous poll has no `PollVote` rows at all (`voterId` is required): who has voted is
  in `PollBallot`, and what was chosen only as a count per answer
  (`PollOption.anonymousVotes`). `castVote` writes the ballot and, in the same transaction
  and one statement, rewrites *every* answer of the poll (+1 chosen, +0 the rest), so no row
  written beside the ballot — its xmin, its place on disk — points at the choice. So an
  anonymous vote cannot be changed. Never add a column, log line or query that links the
  two, and never send results to somebody who has not voted while the poll is open.
  A poll made with `hideResults` sends its result to nobody — maker and admins included,
  open or closed — until the maker or an admin shows it (`showPollResults` →
  `resultsShownAt`, "Offentliggør resultat" in the ⋯ menu, which tells the team).
- **A feed post's pictures** are `PostPhoto` rows (up to `MAX_POST_PHOTOS`), read with
  `readPhotoChoices`.
- **A feed post** is edited (`editPost`: words, pictures and an open poll's answers —
  reworded and added to, taken off only while nobody has voted (`planPollAnswers`); never
  its other settings) and deleted by its author or `canAdministerTeam`; anybody on the team pins and unpins it (`pinPost`).
  Pinned posts lead the first page of `feedPosts` and are not counted in its pages
  (`nextFeedCursor`). A single-choice poll is voted by pressing the answer; only a
  multiple-choice one has "Stem".
- **Tagging** ("@Anna", or "@alle" for the whole team) works the same in a team post, a
  comment and the chat: written into the words, nothing stored, read against the writer's
  team roster when saved (to notify, `MENTIONS`) and when shown (`MentionText`), typed with
  the picker (`useMentionPicker`/`MentionTextarea`, `src/components/mention-picker.tsx`).
  `editPost` tells only those newly tagged; a club post tags nobody.
- **Club logos** (`ClubLogo`, `src/lib/club-logos.ts`) are the super admin's, put in under
  /admin and shared by every team — no `teamId`. A club is found by its folded name
  (`clubKey`), also without a team number ("Hvidovre IF (2)"). Served from
  `/api/club-logos/<id>` to anybody signed in; a new logo is a new row. The opponent's shows
  on the fixture poster (`FixturePoster`): on the front page on match day only, and always at
  the head of a match's details, with the team's comments in the same card. Under a poster
  the note leaves out the meeting time it shows (`withoutMeetingTime`).
- **Pictures** are shrunk in the browser (`downscale.ts`), re-measured on arrival
  (`photo-file.ts`) and served from `/api/photos/<id>` behind the session. The bytes are in
  Postgres, or in a private Supabase Storage bucket when `SUPABASE_URL` and
  `SUPABASE_SECRET_KEY` are set (`storage.ts`; a row's `storageKey` says which, and
  `npm run db:photos` moves the old ones). Pages read `photoId`, never the bytes.
- **A migration that adds a table ends with `ENABLE ROW LEVEL SECURITY`** (Supabase serves
  `public` to the publishable key). Run `npm run db:check` after any schema change.
- **Everything pressable answers the press and is at least 32×32 px.** Each button, link,
  `<summary>`, choice label and sheet trigger carries a press class from `globals.css`,
  chosen by its look: `press-icon` / `press-button` / `press-card` (by size; a card's shade
  is cut by its own rounded corners, and `Card padded={false}` clips its rows to its own),
  `press-text` for a word in a line (with `tap-inline` for the 32 px target without moving
  the line), `press-photo` for a picture. `tests/unit/press-feedback.test.ts` reads the
  source; `e2e/tap-targets.spec.ts` measures the demo team's pages and sheets.
- **On a touch screen words cannot be marked** (`user-select: none` on `body`, `globals.css`):
  a tap marked them on Android. Fields can, and so can anything with `select-text` or
  `select-all` — put one on what a person must copy by hand. `e2e/text-selection.spec.ts`.
- **No Suspense boundaries** (`<Suspense>`, `loading.tsx`): an action that revalidates
  then waits on the boundary and its button can hang ("Stemmer…") on a slow machine. It
  happened twice and failed CI a few runs in ten; `tests/unit/no-suspense.test.ts` refuses it.
- **Notifications go through `notify`/`notifyEach`** (`src/lib/notifications.ts`), never
  `sendPushToUsers` directly: they write a `Notification` row per person (the notification
  center, the bell beside the chat) before the response, and push after it. Everything
  pushes: the only push that can be turned off is the chat's (`TeamMember.mutedPush` holding
  CHAT, per team), and being tagged in the chat (`MENTIONS`) pushes even then. Every notice
  names a `category`. Link it to what
  it is about (`taskId`, `postId`, `matchId`, `challengeId`, `fineId`) so deleting that deletes
  it. The chat has no rows (its own count) but its tags. Comments on one's own post
  are one row per post while unread (`recordComment`). "Set" is `notificationsSeenAt` (the
  bell's count); "ny" is `readAt` null, cleared by opening it in the center or the push.
  The daily job deletes rows older than `KEEP_DAYS`; a new season deletes the fine and
  challenge ones.
- **Feedback** (`Feedback`, `src/lib/feedback.ts`, `src/app/actions/feedback.ts`): every
  page's "+" ("Opret") ends in "Feedback eller fejl" (`FeedbackDialog`) — `CreateMenu` adds
  it, and on a page with no "+" of its own the layout's `FeedbackCreate` draws one with that
  row alone (not on /chat). There is no single-dialog "+": a page's "+" is always the
  drawer. `sendFeedback` (anybody signed in, `takeAttempt("feedback")`) keeps the message, an
  error message (`ErrorCatcher` and the error page remember the last one,
  `src/lib/caught-error.ts`), the page and the browser; the super admin is told (on the
  first team they are on) and reads, marks handled and deletes it under /admin → Feedback.
  It crosses teams on purpose (`prisma`), and goes with the author's account.
- **Usage statistics** (`src/lib/usage.ts`, /admin → Statistik, super admin): the only thing
  stored for them is `Visit`, one row per person per team per day the app was in view, sent
  by `VisitPing` (app layout, once a day) to `/api/visit`; the server decides the day, and a
  visiting super admin is not counted. Everything else is counted from the rows already
  there. It shows totals, **never who** — `/privatliv` promises that. The demo team is left
  out, and the daily job deletes visits after `KEEP_VISIT_DAYS`. Page views are Vercel
  Analytics' (`SafeAnalytics`), not kept here.
- **On a phone the app is only used installed** (PWA, from the home screen). Before the
  first paint `NEEDS_APP_SCRIPT` (`src/lib/install.ts`) marks a phone that is not standalone
  with `data-needs-app` on <html>, and CSS swaps the `(app)` layout's `.app-shell` for
  `AppGate` (`src/components/install-app.tsx`): no way past but "Log ud". Login, `/join`,
  `/hent-appen`, `/privatliv` and `/ny-adgangskode` work in a browser; a computer uses the
  whole app in one. Installing is from Safari or Chrome on an iPhone and Chrome on Android: in any
  other browser or app (Messenger, Facebook, Samsung Internet) `rightBrowserFor`
  says where to go: on Android "Åbn i Chrome" opens the page there (`openInChromeHref`,
  `intent://`), on an iPhone the link is copied, on the gate, /hent-appen, login and invitations.
  Inside another app (Messenger, Facebook…) (`mustMoveFrom`)
  login and invitations show no form at all, only the way out (`RightBrowserFirst`), which
  tries once by itself; elsewhere a notice sits above the form. On a phone, "Fortsæt uden
  appen" (`ContinueWithout`) is a joke: it only shows `/glem-det.jpg`. Safari's guide has steps per look (`iosSafariLook`: iOS 26 or 18 and older, read from
  Safari's `Version/`, since iOS 26 says "iPhone OS 18_6"), and "Ser det anderledes ud?" shows the other. With the app already on an Android phone (`useAppOnPhone`) the gate's "Åbn appen" is
  a plain link to the front page's whole address, which Android hands to the app (an `intent://` stayed in Chrome), with
  where else to open it under it. The e2e fixture opens every page as the installed app;
  `test.use({ installedApp: false })` opens it in the browser.
- **Easter eggs** (`src/lib/easter-eggs.ts`, pure, tested without a clock): the
  tabertrøje (`LoserShirt`) beside whoever has lost the most settled challenges this season
  (`loserShirts`/`mostLosses`, shared on a tie) on the board and their page; on the front page
  between midnight and six before a match that day, "Burde du ikke sove?" with
  `/glem-det.jpg`, once a night (`NightBeforeMatch`, read on the phone's clock); and words in
  a new chat message ("sejr", "mål", "øl", "aflyst"…) rain emojis once (`chatEffect`,
  `EmojiRain`, none for reduced motion). They never stand in the way of a real action.
- **Push and realtime are optional** and silent when unconfigured; the push from `notify`
  and `announce` run after the response via `after()`.
- **Open pages stay current through Realtime nudges** (`src/lib/realtime-topic.ts`): the
  chat (`CHAT_POSTED`), the bell (`NOTIFIED`), the feed (`FEED_CHANGED`) and the fine box
  (`FINES_CHANGED`). A nudge carries nothing but its name. An action that changes the feed
  or the fine box calls `announce` with its event (in `fines.ts` through `refresh(teamId)`);
  a page that shows them renders `<LiveRefresh events={[…]} />`, which `router.refresh()`es
  by the rules in `src/lib/live-refresh.ts`. `tests/integration/live-signals.test.ts` shows
  which actions nudge — add a new one there.
