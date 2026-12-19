# HOA Google account bridge

A small Apps Script web app that lets the site use the HOA's shared Google account without a server
or a paid Firebase plan. It runs **as the HOA account** and does these things:

| Action | Who can call it | What it does |
| --- | --- | --- |
| `list` | Members (board members, the property manager and owners the board approved) for *Governing documents*; board members and the property manager for *Minutes*, *Vendor quotes and proposals* and *Projects* | Lists the files in a library folder |
| `download` | Members for *Governing documents*; board members and the property manager for everything else | Returns a file's bytes (Google Docs as PDF). No library file is shared by link |
| `upload` | Board members and the property manager | Adds a file (PDF, Word, Excel, JPG or PNG) to any library folder |
| `uploadBidQuote` | A logged-in vendor, while their project's bidding is open | Saves one of the vendor's quote files (same kinds) in that project's folder under *Vendor quotes and proposals* |
| `contractors` | Members, maintenance and rental companies (the logins the board adds on Members → Board) | Lists the contractors in the **Contractor contacts** sheet, with their phone numbers |
| `saveContractor`, `removeContractor` | Board members and the property manager | Adds, changes or removes a row in the **Contractor contacts** sheet |
| `shareCalendar` | Members (board members and owners the board approved) | Shares the **Island Creek HOA** calendar (see all event details, no changes) with the caller's login email, so they can add it in Google Calendar. Google Calendar won't subscribe to another Google calendar's secret address |
| `refreshRoster` (weekly trigger, not a web app action) | Nobody: runs on its own, Mondays about 4 AM | Reads the lots' owners from Dare County's public tax parcels and updates `owner` and `verifiedOn` on each `roster` doc. Emails the HOA account when an owner changes or a lot needs a look. Deletes contact info shared for a lot whose owner changed. See *Weekly roster refresh* below |
| `createAssistantKey`, `assistantKeys`, `revokeAssistantKey` | Board members, the property manager and maintenance | Makes, lists and revokes their own assistant keys (Codes page). See *Assistant API* below |
| MCP (`?key=`), `codes.list`, `codes.save`, `codes.remove` | An AI assistant with a keeper's key | Reads and changes the pool and marina codes, logged like changes on the site. See *Assistant API* below |
| `sendCodeEmails` (hourly, trigger only) | Nobody: runs on its own, 7 AM to 9 PM | Emails owners, the board and property manager, rental companies and Spencer's Cove members whose dues cover it about each new code 5 days before it starts, and about a change to today's code |
| `codeMail` | Board members, the property manager and maintenance | Tells the Codes page when code emails last went out |
| `syncNextMeeting` | Board members | Puts the next owners' meeting on the **Island Creek HOA** calendar (the one owners subscribe to), and all-day events for the notice deadlines (60, 30 and 10 days before) on the **Island Creek HOA board deadlines** calendar, with an email reminder a week before each. Replaces the events from its last run |

## How it decides who is calling

The web app URL is public, so the script trusts nothing it is sent:

1. Signed-in callers send their Firebase ID token. The script asks Google's Identity Toolkit
   (`accounts:lookup`) whether it is valid and whose it is. The email must be verified.
2. It reads `boardMembers/{email}` (and, for member actions, `members/{uid}`) from Firestore **using the
   caller's own token**, so `firestore.rules` decides who is on the board and who is an approved owner,
   exactly as in the app. The script has no Firebase keys of its own. Its one Firestore write is the weekly
   roster refresh, which runs as the HOA account from a trigger and which no web app request can start.
3. It touches only files inside the library folder it created. Uploads must be PDF, Word, Excel, JPG or PNG files (checked by their
   first bytes), at most 10 MB.

Owner data never goes out through the web app: the roster refresh only writes it into Firestore, where
`firestore.rules` let members read it as before.

## Set it up (about 15 minutes, once)

Do all of this signed in to the **HOA Google account**.

1. **Make the HOA account an owner of the Firebase project** (needed for the weekly roster refresh, and so the app isn't tied to one person). In the Firebase Console, open the
   project → Project settings → Users and permissions → Add member → the HOA account's email → role
   Owner. Accept the invitation in the HOA account's Gmail. Keep your own account as Owner too until
   everything works; then you can lower it to Editor or remove it.
2. **Create the script.** Go to [script.google.com](https://script.google.com) → New project. Name it
   "Island Creek HOA bridge". Replace the contents of `Code.gs` with this folder's `Code.gs`.
   In Project Settings, tick "Show appsscript.json manifest file in editor", then replace
   `appsscript.json` with this folder's copy.
3. **Create the library folders and the calendar.** In the editor, choose `setup` from the function menu and press Run.
   Approve the permissions it asks for (Drive, Calendar, and connecting to external services). It creates an
   **Island Creek HOA** calendar (owners' meetings), an **Island Creek HOA board deadlines** calendar, and
   **Island Creek HOA Library** in the HOA account's Drive with *Governing documents*, *Minutes*,
   *Vendor quotes and proposals* and *Projects*, all private to the HOA account (it turns off any link sharing). The log shows the folder's link.
4. **Deploy.** Deploy → New deployment → type Web app. Execute as: *Me*. Who has access: *Anyone*.
   Copy the web app URL (it ends in `/exec`).
5. **Connect the site.** Paste the URL into `BRIDGE_URL` in `src/lib/bridge.ts` and merge. The
   Library page and bid quote uploads turn on by themselves.
6. **Publish the updated `firestore.rules`** (Firebase Console → Firestore Database → Rules), so bids can
   carry the uploaded quote.
7. **Let owners add the calendar.** In Google Calendar (as the HOA account), open Settings → *Island Creek HOA*
   → Integrate calendar, and copy **Secret address in iCal format**. Paste it into Board settings → Owners'
   calendar on the site. Members (board and approved owners) then get **Add HOA calendar** on the Directory,
   for Google Calendar, Apple Calendar or Outlook. Apple and Outlook subscribe with the address; Google Calendar
   refuses another Google calendar's address, so for Google the bridge shares the calendar with the member's
   login email instead (it shows in the calendar's Share with specific people). Only members can read the address, since settings are
   member-only. If it ever gets out, press Reset next to it in Google Calendar and paste the new one.
   Board members who want the notice deadlines: *Island Creek HOA board deadlines* → Share with specific
   people → add them (See all event details). Don't tick "Make available to public" on either calendar:
   the site is behind login, and a public calendar would show the meeting place and agenda to anyone.
8. **Add the governing documents.** Drop the bylaws, the Declaration (Book 2520 Page 104) and the
   Articles of Incorporation into *Governing documents*, either in Drive or from the Library page.

## Weekly roster refresh (December 2026)

Every Monday at about 4 AM (Eastern) the bridge checks the roster against Dare County's public tax parcels
(`gs.darecountync.gov` GeoServer, layer `tax_polygonsNN`, the newest tax year it lists; no login or fee). For each
lot already on the roster it sets `owner` from the county record and `verifiedOn` to that day. It never adds or removes
a lot and never changes the address, house name or order: run `scripts/seed_roster.py` for those. It emails the HOA
account when an owner changed (so the board can link the new owner on the Members page), when a lot is missing at the
county or the county has a lot the roster doesn't, and when the county doesn't answer (it tries again the next week).
When an owner changes, it also deletes any contact info shared in the directory for that lot (`contacts`), whether the
lot was sold or only moved into or out of the owner's own LLC; the email names whose was removed, and an owner who
still owns the lot can share it again.

To turn it on:

1. Check that the HOA account is Owner or Editor of the Firebase project (step 1 above). The refresh writes as the HOA
   account, so without it Firestore refuses.
2. Paste the new `Code.gs` **and** `appsscript.json` (they add the Firestore, triggers, send-email and "see your email address" permissions; the last one tells the script where to send its email).
3. Choose `previewRosterUpdate` and press Run. Approve the new permissions. The log lists what it would change and
   writes nothing. If it says Firestore refused the HOA account, go back to step 1.
4. Choose `setup` and press Run. Besides its usual checks it adds the weekly trigger (Triggers, the clock icon,
   shows `refreshRoster`, weekly). Running it again doesn't add a second one.
5. Deploy a new version as below, so the web app runs the same code. The site needs no change.

To run it now, choose `refreshRoster` and press Run. To change the day or hour, edit the trigger under Triggers.

## Contractor contacts (December 2026)

The Contractors page keeps its list in a Google Sheet, **Contractor contacts**, inside *Island Creek HOA
Library* (private to the HOA account, like everything there). To turn it on: paste the new `Code.gs` **and**
`appsscript.json` (it adds the Google Sheets permission), run `setup` once and approve the new permission (it
creates the sheet and logs its folder), then edit the existing deployment to a new version as below.

The board can also edit the sheet directly in Google Sheets, signed in as the HOA account. Keep the columns
in order (Id, Category, Company, Contact, Phone, Email, Notes, Updated by, Updated) and leave Id empty on a
new row: the site fills it in. Category is what they do, such as *Septic company* or *Pool*.

## Assistant API (December 2026)

Whoever keeps the pool and marina code (a board member, the property manager or maintenance) can let their AI assistant
(Muse, Claude, ChatGPT or any other) check and change the codes. It runs in this same web app: no new account or service.

**Keys.** On the Codes page, under *Assistant access*, they name the assistant and select *Create key*. The page shows
the key once, as a connector link (`<web app URL>?key=ick_...`) and as instructions for assistants without connectors.
The bridge keeps only the key's SHA-256 hash, in Script Properties (`AKEY_...`), with the keeper's email. Up to 5 keys a
person. *Revoke* stops a key at once. Every call also checks that the key's owner is still in `boardMembers`, `managers`
or `maintenance`, so removing someone on the Members page also stops their assistant. Apps Script can't read request
headers, so the key goes in the URL or the JSON body; anyone with the link can change the codes, so it's kept private
like a password.

**MCP.** Add the connector link as a custom connector (remote MCP server, no sign-in). The server answers Streamable
HTTP JSON-RPC (`initialize`, `tools/list`, `tools/call`, `ping`) with plain JSON and no sessions. Tools:

| Tool | What it does |
| --- | --- |
| `get_pool_codes` | The code in use today and the planned ones, and whether today's is set at the gates |
| `save_pool_code` | `starts_on` (YYYY-MM-DD, "June 1" or "today"), `code`, optional `note`, `set_at_gates` (today only). Adds or changes a code |
| `remove_pool_code` | `starts_on`. Removes a planned code (kept in the log) |

Apps Script answers through a redirect to `script.googleusercontent.com`. MCP clients built on `fetch` follow it; one
that doesn't can still use the plain HTTP calls below.

**Plain HTTP**, for assistants without MCP: `GET <web app URL>?key=...&action=codes.list` reads the codes, and
`POST <web app URL>` with `{"action": "codes.save", "key": "...", "starts_on": "2027-06-01", "code": "1234"}` (or
`"codes.remove"` with `starts_on`) changes them. Answers are `{ "ok": true, "result": ... }` or `{ "ok": false,
"error", "message" }`.

**Keeping a leaked link from doing much.** With no sign-in step, a key in the wrong hands is the risk, so:

- A key can only read and change pool and marina code records, nothing else on the site. The portal only records the
  code set at the gates, so any record can be changed, including the code in use and earlier ones.
- It expires after 90 days; the keeper makes a new one on the Codes page.
- Every change is emailed at once to the board, the property manager and the key's owner, naming the assistant, so
  an unexpected change is noticed and the key revoked.
- A key can make at most 10 changes a day, and all keys together 20 (Eastern days). Reading isn't limited.
- Every change shows in the change log, marked *by assistant*, and can be put back on the site.

Code emails follow as for changes made on the site. An OAuth sign-in for connectors (no key in the link) would need a
server that can read headers, such as Cloudflare Workers' free plan; that's the one thing here that would need a new
sign-up, and it can be added later without changing the tools.

## Code emails (December 2026)

Every hour from 7 AM to 9 PM the bridge checks the codes. Each code goes by email to approved owners, board members, the
property manager, rental companies, and Spencer's Cove members whose dues are paid through its start date, 5 days before
it starts. A change to the code in use goes out at the next run. Each person gets their own email (nobody sees the other
addresses), listing everything new for them. People added later get the code in use on the next run. Maintenance and
vendors never get them. To stop emails to someone who asks, add their email to the Script Property `CODE_MAIL_OFF`
(Project Settings, Script Properties; separate several with commas).

**Gmail's daily limit.** A free Google account can email about 100 recipients a day from a script (a Workspace account
1,500), and every Cc or Bcc counts as one, so putting everyone on Bcc wouldn't stretch it. Instead each code goes out 5
days ahead, which leaves room for about 500 people, and anyone left when the day's limit is reached gets it on the next
day's run. 5 emails a day are kept back for the roster email. The Codes page shows how many are waiting. If the
community outgrows that, a free sending service (Brevo's free plan allows 300 a day, for example) plugs in by changing
`sendCodeEmail()` and `codeMailQuota()` in `Code.gs`; nothing else changes.

## Turning on the assistant API and code emails

1. The HOA account must be Owner or Editor of the Firebase project (step 1 above), as for the roster refresh: the API
   reads and writes codes as the HOA account.
2. Paste the new `Code.gs` (`appsscript.json` hasn't changed).
3. Choose `previewCodeEmails` and press Run. The log lists who would get which code email, and sends nothing. The first
   real run counts the code in use now as already sent, so turning this on doesn't email everyone the current code.
4. Choose `setup` and press Run. It adds the hourly `sendCodeEmails` trigger. Running it again doesn't add another.
5. Deploy a new version as below. *Assistant access* then appears on the Codes page for the board, the property manager
   and maintenance.

## Moving to the login-only site (December 2026)

Earlier versions shared *Governing documents* with anyone who had the link. After updating `Code.gs` as
below, **run `setup` once**: it turns off link sharing on every library folder and file. Links people
saved before then stop working; members open the files from the Library page instead.

## Owners' calendar (December 2026)

After pasting the new `Code.gs`, **run `setup` once** (it creates the board deadlines calendar), deploy a new
version, then do step 7 above. The next "Update HOA calendar" in Board settings moves the notice deadlines
off the owners' calendar.

## Changing the script later

Paste the new `Code.gs` (and `appsscript.json` if it changed; new permissions are asked for on the next
run), run `setup` again if the folders changed (it keeps existing files and renames folders as needed), then Deploy → Manage deployments → edit the existing deployment → Version:
New version. Editing the existing deployment keeps the same URL, so the site needs no change.

## Limits

All free. A free Google account allows Apps Script 20,000 outside calls and 90 minutes of trigger time a
day, and Drive's 15 GB is shared with the account's Gmail and Photos. See
[Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas).
