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
index.html          Public home page, the only page without login (mounts src/landing).
directory.html      Directory page entry (mounts src/directory).
roll-call.html      Roll-call page entry (mounts src/roll-call).
projects.html       Projects page entry (board only; mounts src/projects).
codes.html          Pool and marina code (members, maintenance, rental companies, Spencer's Cove members; mounts src/codes).
bid.html            Vendor bid page, opened from a link; vendors log in by email (mounts src/bid).
src/directory/      Read-only owner/house directory.
src/projects/       Projects: list, details, history, bid comparison, award, linked motions.
src/bid/            What a vendor sees: scope, deadline, login by email link, their sealed bid.
src/lib/projects.ts Projects, bid pages and bids in Firestore.
src/roll-call/      Live, shared meeting attendance, quorum, motions, notes.
src/lib/firebase.ts Firebase project config + client (safe to commit -- see below).
src/lib/meeting.ts  Firestore reads/writes and live listener hooks.
src/shared/         Pieces shared by the pages: site navigation, SiteGate (login + member check
                    around every member page), the login form, the ask to be confirmed.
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

- **`projects/{id}`** — a community project: `title`, `description`, `status`
  (proposed, approved, bidding, in-progress, done), `budget`, `lead`, `updates`
  (dated history), `motions` (links to `meetings/{date}` motion ids, each marked
  approve, award or other), `awarded` (vendor, price, meeting). Board only.
- **`projects/{id}/bids/{uid}`** — one sealed bid per vendor (the id is the
  vendor's login id): company, contact, price, timeline, license, insurance and
  a link to their written quote. Only board members and that vendor can read it;
  the vendor can change it only while bidding is open and before the deadline,
  checked against the server clock in `firestore.rules`.
- **`bidRequests/{id}`** — the vendor-facing half of a project out for bids: title,
  scope, location, contact note, `closesAt`, `open`. No budget, no owner data.
  Readable by anyone logged in (vendors log in on the bid page).
- **`boardMembers/{email}`** — the board. The document id is the board member's
  email in lowercase. The first one is added by hand in the Firebase Console; after
  that, board members add and remove each other on the Members page. Nobody can
  remove themselves, so the board is never left empty.
- **`members/{uid}`** — one per login. An owner asks to be linked to their lot the
  first time they log in (or on the Proxies page); the board confirms them and links the lot(s) on the Members page, or
  declines. Only linked owners can sign a proxy online, so it counts as filed with the
  Secretary. A vendor the board blocks gets one too (`status: blocked`), which stops
  their bids.
- **`contacts/{uid}`** — contact info an owner chose to share with other owners in the
  directory: `name`, `lots` (always the lots they're linked to), and optional `phone`,
  `email`, `note`. Only that owner writes or removes it. Board members and confirmed owners
  read it; the property manager, maintenance, rental companies and vendors can't. It's
  deleted when the weekly roster refresh sees a new owner for one of its lots (any change,
  a sale or an LLC move alike; the owner can share again), and in the same write when the
  board unlinks, declines or blocks the person (the rules refuse a change that would leave
  it behind).
- **`lotStanding/{address}`** — `pastDue: true` when a lot's assessments are more than
  30 days late (bylaws 3.1.6): no proxy for that lot, and a board member's roll call
  won't take its vote. Readable only by the board and that lot's linked owners.
- **`maintenance/{email}`, `pmcs/{email}`** — maintenance and rental companies (PMCs),
  added by the board on Members -> Board. They log in but see only `codes.html`.
- **`coveMembers/{email}`** — Spencer's Cove (the neighboring community) pool and marina
  members: `name`, optional `address`, `paidThrough` (YYYY-MM-DD, or empty for not paid), and
  who set it when. The board or the property manager adds them and sets the date on Members ->
  Spencer's Cove. Until that day ends they log in and see only `codes.html`, and only the codes
  that start on or before that date.
- **`poolCodes/{YYYY-MM-DD}`** — the pool and marina code from that day until the next
  one (`startsOn` repeats the date, so a Spencer's Cove member's query can be limited to it;
  older codes get it when the board, property manager or maintenance opens the page). Members
  and rental companies read it, Spencer's Cove members only the codes their dues cover; the board, property manager and maintenance
  change it. Never deleted (`removed: true`). The codes are never in this repository.
- **`codeLog/{id}`** — every code change and every "set at the gates", written in the
  same batch as the change (the rules check it). Can't be edited or deleted. Read by the
  board, property manager and maintenance.

Bid quotes are links (Google Drive, Dropbox, the vendor's site), not uploads:
file uploads need Cloud Storage, which needs the paid Blaze plan.

## Who can do what

Everything except the home page is behind login. GitHub Pages is static, so the pages
themselves (HTML and JavaScript) can be downloaded by anyone; the data is what's
protected, by `firestore.rules` and the Apps Script bridge.

| | Logged out | Logged in, not confirmed | Vendor | Owner (confirmed by the board) | Property manager | Board |
|---|---|---|---|---|---|---|
| Home page | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| A bid page they were sent, their own bid | | ✓ | ✓ | ✓ | ✓ | ✓ |
| Directory, governing documents | | | | ✓ | ✓ | ✓ |
| Owners' shared contact info in the directory | | | | ✓ (share own) | | ✓ |
| Roll call, proxies | | | | ✓ | view only | ✓ |
| Sign a proxy online, vote, count toward quorum | | | | ✓ (own lot, not past due) | | |
| Record a paper proxy, confirm or revoke any proxy | | | | revoke own | | ✓ |
| Projects, all bids (record and edit), minutes and quote folders | | | | | ✓ | ✓ |
| Mark a lot past due (Members → Lots) | | | | | ✓ | ✓ |
| Board settings, approve owners, block vendors, add board or property manager, propose awards | | | | | | ✓ |

The property manager is `managers/{email}`, added by a board member on Members → Board.

Logging in alone grants nothing: anyone can log in with an email link. An owner then
asks the board to confirm them (name and lot address), and a board member links their
lot on the Members page. Vendors are never confirmed, so they only ever see bid pages.

## One-time setup for projects and bids

1. Publish the updated `firestore.rules`.
2. Add yourself as the first board member: Firebase Console -> Firestore -> Start
   collection `boardMembers` -> Document ID = your email in lowercase (for example
   `name@example.com`), with any field (for example `name`). Add everyone else on
   the Members page.
3. Email link sign-in must be on (step 2 below). Vendors log in the same way.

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

Owners update by themselves: every Monday the Apps Script bridge reads each lot's owner from Dare County's public
tax parcels and updates `owner` and `verifiedOn` (see "Weekly roster refresh" in `apps-script/README.md`). It emails
the HOA account when an owner changes. It doesn't add or remove lots or touch house names or order; for those, and
for a fix the county doesn't have yet, use the seed script below.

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

No browser can write the roster, so the script logs in as you: it asks the
gcloud CLI for a Google access token (run `gcloud auth login` once, with an
account that is Owner or Editor of the Firebase project), or takes one with
`--access-token`. Google credentials skip `firestore.rules`.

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

## Checking the security rules

`scripts/rules.test.mjs` runs about 50 allow/deny checks against `firestore.rules` on the
local emulator (board lockout, owner linking, past-due lots, vendor blocking). How to
run it is at the top of the file.

`scripts/roster-refresh.test.mjs` runs the bridge's weekly roster refresh against the
emulator with made-up county data:
`npx firebase-tools emulators:exec --only firestore --project demo-icroster "node scripts/roster-refresh.test.mjs"`.

`scripts/code-mail.test.mjs` runs the bridge's pool code email features (changes emailed to the +codes address, and
the code emails to owners, rental companies and Spencer's Cove members) against the emulator with made-up people:
`npx firebase-tools emulators:exec --only firestore --project demo-iccodes "node scripts/code-mail.test.mjs"`.
