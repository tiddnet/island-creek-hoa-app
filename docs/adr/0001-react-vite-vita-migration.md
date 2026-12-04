# ADR 0001: Migrate to React + Vite + Tailwind v4 to adopt the Vita design system

Status: Proposed (2026-12-04)

## Problem

The app is plain HTML/CSS/JS (584 lines, no build step, Firebase SDK imported
from the gstatic CDN). We want to use the Vita design system (React +
Tailwind v4 components, tokens, audit, agent skills), which cannot run without
a build step. Nothing in the repo today can host it.

## Verified facts (checked 2026-12-04)

- GitHub Pages is configured `build_type: legacy`, source `main` at `/`.
- `index.html` (directory) and `roll-call.html` are the two pages; URLs must
  keep working.
- Site lives at `/island-creek-hoa-app/` (project site, not domain root).
- Node and npm are installed locally; pnpm is not.
- `docs/ARCHITECTURE.md` says not to hide the Firebase web config behind an
  env var or build step. That rule is about the config file, not about
  having a build: `js/config.js` stays committed as-is.

## Decision

1. Scaffold Vite + React + TypeScript + Tailwind v4 in this repo, on branch
   `feat/vita-react-vite`, in a worktree. `main` and the live site are not
   touched until merge.
2. Multi-page Vite config with two entries (`index.html`, `roll-call.html`),
   `base: "/island-creek-hoa-app/"`.
3. Use the npm `firebase` package instead of the CDN import; keep the
   committed public web config and the same Firestore reads/writes
   (`roster` read-only, `meetings` live via `onSnapshot`).
4. Run `npx github:Jacopospina/vita init` (CLI source reviewed 2026-12-04: it
   copies files, appends `@AGENTS.md` to `CLAUDE.md`, adds a PostToolUse audit
   hook to `.claude/settings.json`, and runs `npm install` of runtime deps).
5. Rebuild the two pages with Vita components. Behavior is unchanged.
6. Deploy with a GitHub Actions workflow publishing `dist/`. Switching the
   Pages source from "branch" to "GitHub Actions" is a repo setting change
   made only with explicit owner go-ahead, after the branch is verified.

## Amendment 2026-12-04: show when the lot list was verified

The lot list is built before each meeting by checking Dare County public
records (owner decision, same day). A wrong list means a wrong quorum, so the
roll call shows "Lot list verified against Dare County records on <date>".

- The date is a `verifiedOn` field (YYYY-MM-DD string) on each `roster` doc,
  written by `scripts/seed_roster.py` via a required `--verified-on` flag.
  Required, not defaulted to today: the date records the owner's verification,
  not when the script happened to run.
- No `firestore.rules` change: a new collection would be denied by the
  catch-all rule, so the field lives on the existing `roster` docs.
- The page shows the oldest `verifiedOn` across all lots. If any lot lacks
  the field (before the next seed run), it says "Lot list verification date
  not recorded" instead of hiding the line.
- Backwards compatible: the current live app ignores the extra field. I do
  not run the seed script or write to production Firestore as part of this
  work; the owner runs it.

## Test method note (2026-12-04)

Dev builds accept `?date=YYYY-MM-DD` (guarded by `import.meta.env.DEV`; production
builds ignore it) so writes can be exercised against a throwaway `meetings/<date>`
doc in the live Firestore project and then deleted. Used once with 2099-01-01.

## Why this helps

Gives a consistent, accessible, mobile-friendly UI (the app is used on phones
at meetings) and a pilot for judging Vita before using it on larger projects.

## Risks and rollback

- Broken base path -> 404 assets. Mitigation: verify `vite preview` at the
  real base path before merge.
- Real owner data must never enter the repo. Rebuild reads Firestore only;
  no fixtures with real names. Audit with a grep for known owner surnames
  before commit.
- Rollback: set Pages source back to `main` `/` and revert the merge; the
  old static files remain in git history.
- Firestore rules and auth posture are out of scope and unchanged.

## Out of scope

Firebase Auth, offline persistence, new features.

## Status update 2026-12-04

Implemented on `feat/vita-react-vite` (not merged, not committed): both pages
rebuilt with Vita, old `js/` and `css/` removed, README and ARCHITECTURE
updated, `.github/workflows/deploy.yml` added (build + Vita audit on every
push/PR; deploy to Pages from `main` only). Verified: clean `npm ci`, build,
audit (0 violations), production build served at the real base path. Not done
and owner-gated: switching Settings -> Pages -> Source to "GitHub Actions"
(until then the workflow's deploy job will fail and Pages keeps serving the
old branch root), and running `seed_roster.py --verified-on`.
