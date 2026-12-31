# 0002: A public neighborhood site beside the portal

Date: 2026-12-30. Status: proposed.

## Decision

The public site (`tiddnet/island-creek-site`) is a separate repository with its
own GitHub Pages deploy and takes the domain apex. This portal stays at its
current address. Set the custom domain on the site's repository only.

Owners publish reviews and photos here, on `my-house.html`, so there is one
login. The public site has no login and only reads `houses/{lot address}`.

## Rejected

- Domain on this repository, portal under `/portal/`: moves the portal, logs
  everyone out and risks the login email limit.
- A login on the public site: a second sign-in, since sessions are per origin.

## Consequences

- `houses/*` is the first data here readable without logging in. Those reads use
  the same free quota as the portal. Photos are capped at 12 per lot and about
  100 KB each, but heavy traffic or a scraper could still use up the day's reads
  or the month's download allowance, and the portal would stop loading too.
- Owners choose which reviews show. The board can remove a review or photo (from
  the Firebase Console; there's no button yet). That doesn't block the owner
  from publishing it again; unlinking the owner does.
- After a sale, unlink the old owner and delete `houses/{lot}`.
