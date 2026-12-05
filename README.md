# Island Creek HOA — live tools

Static site (React + Vite, GitHub Pages) + Firestore backend for two Island Creek HOA
tools: a read-only owner directory and a live, multi-device meeting
roll-call/quorum tracker.

This repo intentionally contains **no real owner names, addresses, or
attendance data** — that all lives in Firestore. The app is generic: it
renders whatever's in the `roster` and `meetings` collections. This keeps
the repo safe to make public (required for free GitHub Pages) even though
the data it displays isn't public in the same durable, permanent way a git
history is.

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for the full
walkthrough — request flow end to end, the Firestore data model, why the
two-repo split exists, and the planned auth approach.

## Layout

```
index.html          Directory page entry (mounts src/directory).
roll-call.html      Roll-call page entry (mounts src/roll-call).
src/directory/      Read-only owner/house directory.
src/roll-call/      Live, shared meeting attendance, quorum, motions, notes.
src/lib/firebase.ts Firebase project config + client (safe to commit -- see below).
src/lib/meeting.ts  Firestore reads/writes and live listener hooks.
src/shared/         Small pieces shared by both pages (site navigation).
src/components/vita, src/styles/vita   Vita design system (generated; do not edit,
                    run `npm run vita:update`). Product files live in vita/.
.github/workflows/deploy.yml   Build, audit, deploy to GitHub Pages.
docs/adr/           Decision records (start with 0001).
docs/vita-feedback.md   Running notes on the Vita design system pilot.
firestore.rules     Security rules -- paste into Firebase Console -> Rules.
scripts/seed_roster.py  One-time (or re-run-on-change) roster loader, reads
                     from a LOCAL, PRIVATE file -- never commit real data here.
```

## Data model (Firestore)

- **`roster/{slug}`** — one doc per lot: `address`, `owner`, `house`,
  `order` (north-to-south sort index), `verifiedOn` (date the lot list was
  checked against Dare County records, shown on both pages). Seeded/updated via
  `scripts/seed_roster.py`, not edited from the app.
- **`meetings/{YYYY-MM-DD}`** — one doc per calendar day (device-clock
  date, not editable in the UI): `checked` (map of address -> bool),
  `quorum` (number). Read and written live by `roll-call.html` via
  Firestore's real-time listeners (`onSnapshot`) — every open tab on the
  same day's page sees every other tab's changes within ~1 second, no
  backend code required.

- **`settings/board`** — board settings: `nextMeeting` (YYYY-MM-DD), `agenda`
  (items owners can direct proxy votes on), `electronicProxies` (off until
  bylaws 3.1.5 is amended; see the Board settings page).
- **`proxies/{meeting}_{lot}`** — one proxy per lot per meeting, general or
  directed, paper (recorded by the Secretary with witness and date) or
  electronic (signed by a logged-in owner, counted once the Secretary confirms
  the owner). See `src/lib/proxies.ts` for how each bylaw and NC rule is met.

## One-time setup for proxies

1. Publish the updated `firestore.rules` (Firebase Console -> Firestore -> Rules).
   Until then the Proxies and Board settings pages can't load; the roll call
   keeps working without them.
2. Firebase Console -> Authentication -> Sign-in method: turn on **Email link
   (passwordless sign-in)**. Under Settings -> Authorized domains, add
   `tiddnet.github.io`.

## Trying it locally without touching real data

```bash
npx firebase-tools emulators:start --only firestore,auth --project island-creek-hoa
VITE_FIREBASE_EMULATOR=1 npm run dev
```

Login links appear in the emulator's terminal output instead of email.

## Is my Firebase config a secret?

No. `src/lib/firebase.ts`'s `apiKey` etc. identify the project to Firebase's client
SDK — they don't grant access on their own (this is explicitly documented
Firebase behavior). **Actual access control is `firestore.rules`.** Don't
add secrets (service account keys, admin credentials) to this repo; there
should never be a reason to.

## Updating the roster

Ownership changes, a new PM match, a correction -- update it in the source
of truth (the private `island-creek-hoa` repo's `data/directory.json`), then
re-run:

```bash
python3 scripts/seed_roster.py --project-id island-creek-hoa \
    --source ~/git/island-creek-hoa/data/directory.json \
    --verified-on YYYY-MM-DD
```

`--verified-on` is required: it is the date you verified the list, not the
date you ran the script.

This overwrites all 16 `roster` docs from that file. It does not touch
`meetings`.

## Current security posture (bootstrap phase)

Both `roster` and `meetings` are currently world-read-write in
`firestore.rules` — anyone with the site URL could read or edit the data.
That's a deliberate, temporary tradeoff (see
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#current-security-posture-and-the-auth-plan)
for the reasoning and the planned Firebase Auth rollout once this tool has
more than one real user).

## Local development

```bash
npm ci
npm run dev        # http://localhost:5173/island-creek-hoa-app/
npm run build      # typecheck + production build into dist/
npm run vita:audit # design-system audit (also runs in CI)
```

In dev only, `roll-call.html?date=YYYY-MM-DD` points the page at a different
meeting doc. Use a far-future date (for example 2099-01-01) to test writes,
then delete that doc. Production builds ignore the parameter.

## Deploying

`.github/workflows/deploy.yml` builds, runs the audit, and publishes `dist/`
to GitHub Pages on every push to `main`. Pull requests run build + audit only.
Requires **Settings -> Pages -> Source: GitHub Actions** (a one-time repo
setting; until it is switched, Pages keeps serving the branch root).
