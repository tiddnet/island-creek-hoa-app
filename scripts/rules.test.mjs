// Checks firestore.rules on the local emulator only (project "demo-icrules", never live data).
//
//   mkdir -p /tmp/rt && cd /tmp/rt && npm i firebase-tools @firebase/rules-unit-testing firebase
//   cp <repo>/scripts/rules.test.mjs . && npx firebase emulators:exec --only firestore --project demo-icrules \
//     "node rules.test.mjs <repo>/firestore.rules"
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing"
import { readFileSync } from "node:fs"
import { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp, collection, getDocs, collectionGroup, Timestamp, writeBatch, query, orderBy } from "firebase/firestore"

const env = await initializeTestEnvironment({
  projectId: "demo-icrules",
  firestore: { rules: readFileSync(process.argv[2], "utf8"), host: "127.0.0.1", port: 8080 },
})
const tok = (email) => ({ email, email_verified: true })
const todd = env.authenticatedContext("todd", tok("Todd@Example.com")).firestore()
const ann = env.authenticatedContext("ann", tok("ann@example.com")).firestore()
const bob = env.authenticatedContext("bob", tok("bob@example.com")).firestore()
const ven = env.authenticatedContext("ven", tok("ven@example.com")).firestore()
const anon = env.unauthenticatedContext().firestore()
const LOT = "39200 Island Creek Dr", LOT2 = "39202 Island Creek Dr"
let n = 0, failed = 0
const t = async (name, p) => { n++; try { await p; console.log("ok  ", name) } catch (e) { failed++; console.log("FAIL", name, e.message) } }

await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore()
  await setDoc(doc(db, "boardMembers", "todd@example.com"), { name: "console" }) // console-added
  await setDoc(doc(db, "bidRequests", "p1"), { open: true, closesAt: Timestamp.fromMillis(Date.now() + 864e5) })
  await setDoc(doc(db, "roster", "lot-1"), { address: LOT, owner: "Owner", order: 0 })
  await setDoc(doc(db, "meetings", "2027-01-10"), { checked: {} })
})

// Logged out: nothing is readable
await t("anon can't read roster", assertFails(getDocs(collection(anon, "roster"))))
await t("anon can't read meetings", assertFails(getDoc(doc(anon, "meetings", "2027-01-10"))))
await t("anon can't write meetings", assertFails(setDoc(doc(anon, "meetings", "2027-01-10"), { checked: { [LOT]: true } }, { merge: true })))
await t("anon can't read settings", assertFails(getDoc(doc(anon, "settings", "board"))))
await t("anon can't read bid pages", assertFails(getDoc(doc(anon, "bidRequests", "p1"))))
await t("anon can't read proxies", assertFails(getDocs(collection(anon, "proxies"))))
// A vendor logs in for the bid page only
await t("vendor reads bid page", assertSucceeds(getDoc(doc(ven, "bidRequests", "p1"))))
await t("vendor can't read roster", assertFails(getDocs(collection(ven, "roster"))))
await t("vendor can't read meetings", assertFails(getDoc(doc(ven, "meetings", "2027-01-10"))))
// Board
await t("board reads roster", assertSucceeds(getDocs(collection(todd, "roster"))))
await t("board records attendance", assertSucceeds(setDoc(doc(todd, "meetings", "2027-01-10"), { checked: { [LOT]: true } }, { merge: true })))
await t("board can't write roster from the browser", assertFails(setDoc(doc(todd, "roster", "lot-1"), { owner: "X" }, { merge: true })))

// Board membership
await t("console-added board member can read own entry", assertSucceeds(getDoc(doc(todd, "boardMembers", "todd@example.com"))))
await t("non-board can't list board", assertFails(getDocs(collection(ann, "boardMembers"))))
await t("non-board can't add self to board", assertFails(setDoc(doc(ann, "boardMembers", "ann@example.com"), { name: "Ann", addedBy: "ann@example.com", addedAt: serverTimestamp() })))
await t("board adds board member", assertSucceeds(setDoc(doc(todd, "boardMembers", "bob@example.com"), { name: "Bob", addedBy: "Todd@Example.com", addedAt: serverTimestamp() })))
await t("board can't add uppercase id", assertFails(setDoc(doc(todd, "boardMembers", "X@example.com"), { name: "", addedBy: "Todd@Example.com", addedAt: serverTimestamp() })))
await t("board lists board", assertSucceeds(getDocs(collection(todd, "boardMembers"))))
await t("can't remove yourself", assertFails(deleteDoc(doc(todd, "boardMembers", "todd@example.com"))))
await t("board member reads another board entry", assertSucceeds(getDoc(doc(bob, "boardMembers", "todd@example.com"))))

// Settings
await t("board reads settings", assertSucceeds(getDoc(doc(todd, "settings", "board"))))
await t("non-board can't change settings", assertFails(setDoc(doc(ann, "settings", "board"), { electronicProxies: true }, { merge: true })))
await t("board changes settings", assertSucceeds(setDoc(doc(todd, "settings", "board"), { electronicProxies: true, nextMeeting: "2027-01-10" }, { merge: true })))

// Members
await t("ann requests access", assertSucceeds(setDoc(doc(ann, "members", "ann"), { email: "ann@example.com", name: "Ann", note: "", lotsClaimed: [LOT], requestedAt: serverTimestamp() })))
await t("pending owner can't read roster", assertFails(getDocs(collection(ann, "roster"))))
await t("pending owner can't read meetings", assertFails(getDoc(doc(ann, "meetings", "2027-01-10"))))
await t("pending owner can't read settings", assertFails(getDoc(doc(ann, "settings", "board"))))
await t("ann can't approve herself on create", assertFails(setDoc(doc(bob, "members", "bob"), { email: "bob@example.com", name: "B", note: "", lotsClaimed: [], requestedAt: serverTimestamp(), status: "approved" })))
await t("ann can't approve herself", assertFails(updateDoc(doc(ann, "members", "ann"), { status: "approved", lots: [LOT] })))
await t("ann can't read others/list", assertFails(getDocs(collection(ann, "members"))))
await t("ann reads own", assertSucceeds(getDoc(doc(ann, "members", "ann"))))
await t("ann edits her ask", assertSucceeds(updateDoc(doc(ann, "members", "ann"), { note: "Co-owner with Sam" })))
await t("ann can't file e-proxy before approval", assertFails(setDoc(doc(ann, "proxies", "2027-01-10_x"), {
  meeting: "2027-01-10", lot: LOT, ownerName: "Ann", holder: { kind: "secretary", name: "Secretary" }, type: "general", method: "electronic", consent: true, ownerLinked: true, signerUid: "ann", signerEmail: "ann@example.com", signedAt: serverTimestamp() })))
await t("board lists members", assertSucceeds(getDocs(collection(todd, "members"))))
await t("board approves with lot", assertSucceeds(updateDoc(doc(todd, "members", "ann"), { status: "approved", lots: [LOT], decidedBy: "Todd@Example.com", decidedAt: serverTimestamp() })))
await t("approved owner reads roster", assertSucceeds(getDocs(collection(ann, "roster"))))
await t("approved owner reads settings", assertSucceeds(getDoc(doc(ann, "settings", "board"))))
await t("approved owner records on the roll call", assertSucceeds(setDoc(doc(ann, "meetings", "2027-01-10"), { checked: { [LOT2]: true } }, { merge: true })))
await t("approved owner can't write roster", assertFails(setDoc(doc(ann, "roster", "lot-1"), { owner: "X" }, { merge: true })))
await t("board can't decline while keeping lots", assertFails(updateDoc(doc(todd, "members", "ann"), { status: "declined", lots: [LOT], decidedBy: "Todd@Example.com", decidedAt: serverTimestamp() })))

const eproxy = (lot, id) => setDoc(doc(ann, "proxies", id), {
  meeting: "2027-01-10", lot, ownerName: "Ann", holder: { kind: "secretary", name: "Secretary" }, type: "general", method: "electronic", consent: true, ownerLinked: true, signerUid: "ann", signerEmail: "ann@example.com", signedAt: serverTimestamp() })
await t("linked owner files e-proxy for own lot", assertSucceeds(eproxy(LOT, "2027-01-10_a")))
await t("linked owner can't file for another lot", assertFails(eproxy(LOT2, "2027-01-10_b")))
await t("ann can't confirm", assertFails(updateDoc(doc(ann, "proxies", "2027-01-10_a"), { confirmed: { at: serverTimestamp(), by: "x" } })))
await t("ann revokes own proxy", assertSucceeds(updateDoc(doc(ann, "proxies", "2027-01-10_a"), { revoked: { at: serverTimestamp(), by: "owner" } })))
const paper = (db, lot, id) => setDoc(doc(db, "proxies", id), {
  meeting: "2027-01-10", lot, ownerName: "Sam", holder: { kind: "secretary", name: "Secretary" }, type: "general", method: "paper", witness: "W", datedOn: "2027-01-01", signedAt: serverTimestamp() })
await t("non-board can't record paper proxy", assertFails(paper(ann, LOT2, "2027-01-10_c")))
await t("anon can't record paper proxy", assertFails(paper(anon, LOT2, "2027-01-10_c")))
await t("board records paper proxy", assertSucceeds(paper(todd, LOT2, "2027-01-10_c")))
await t("anon can't revoke", assertFails(updateDoc(doc(anon, "proxies", "2027-01-10_c"), { revoked: { at: serverTimestamp(), by: "x" } })))
await t("members read proxies", assertSucceeds(getDocs(collection(ann, "proxies"))))

// Standing
await t("non-board can't mark past due", assertFails(setDoc(doc(ann, "lotStanding", LOT), { pastDue: false, updatedBy: "ann@example.com", updatedAt: serverTimestamp() })))
await t("board marks lot past due", assertSucceeds(setDoc(doc(todd, "lotStanding", LOT), { pastDue: true, updatedBy: "Todd@Example.com", updatedAt: serverTimestamp() })))
await t("owner reads own lot standing", assertSucceeds(getDoc(doc(ann, "lotStanding", LOT))))
await t("owner can't read neighbor standing", assertFails(getDoc(doc(ann, "lotStanding", LOT2))))
await t("anon can't read standing", assertFails(getDoc(doc(anon, "lotStanding", LOT))))
await t("past-due owner can't refile e-proxy", assertFails(eproxy(LOT, "2027-01-10_a")))
await t("board can't record paper proxy for past-due lot", assertFails(paper(todd, LOT, "2027-01-10_d")))
await t("board clears past due", assertSucceeds(setDoc(doc(todd, "lotStanding", LOT), { pastDue: false, updatedBy: "Todd@Example.com", updatedAt: serverTimestamp() })))
await t("owner refiles after standing cleared", assertSucceeds(eproxy(LOT, "2027-01-10_a")))

// Vendors
const bid = (db, uid, email) => setDoc(doc(db, "projects", "p1", "bids", uid), { company: "Co", contactName: "V", email, price: 100, timeline: "2w", insured: true, submittedAt: serverTimestamp() })
await t("vendor bids", assertSucceeds(bid(ven, "ven", "ven@example.com")))
const shortBid = (db, uid, email) => setDoc(doc(db, "projects", "p1", "bids", uid), { company: "Co2", contactName: "W", email, price: 200, quoteUrl: "https://example.com/q.pdf", submittedAt: serverTimestamp() })
await t("vendor bids with just a quote and a total", assertSucceeds(shortBid(bob, "bob", "bob@example.com")))
await t("vendor bid with several quote files", assertSucceeds(updateDoc(doc(bob, "projects", "p1", "bids", "bob"), { quoteFiles: [{ id: "f1", name: "Co2 - plaster.docx" }, { id: "f2", name: "Co2 - tile.pdf" }], quoteFile: null, updatedAt: serverTimestamp() })))
await t("no more than 10 quote files", assertFails(updateDoc(doc(bob, "projects", "p1", "bids", "bob"), { quoteFiles: Array.from({ length: 11 }, (_, i) => ({ id: "f" + i, name: "x.pdf" })), updatedAt: serverTimestamp() })))
await t("board lists all bids (collection group)", assertSucceeds(getDocs(collectionGroup(todd, "bids"))))
await t("non-board can't list all bids", assertFails(getDocs(collectionGroup(ann, "bids"))))
await t("board blocks vendor", assertSucceeds(setDoc(doc(todd, "members", "ven"), { email: "ven@example.com", name: "Co", kind: "vendor", status: "blocked", lots: [], decidedBy: "Todd@Example.com", decidedAt: serverTimestamp() })))
await t("blocked vendor can't change bid", assertFails(updateDoc(doc(ven, "projects", "p1", "bids", "ven"), { price: 50, updatedAt: serverTimestamp() })))
await t("board unblocks vendor (delete)", assertSucceeds(deleteDoc(doc(todd, "members", "ven"))))
await t("unblocked vendor changes bid", assertSucceeds(updateDoc(doc(ven, "projects", "p1", "bids", "ven"), { price: 50, updatedAt: serverTimestamp() })))
// Bids the board enters after the fact (came by email or on paper)
const boardBid = (db, id, by, extra = {}) => setDoc(doc(db, "projects", "p1", "bids", id), { company: "Pool Co", contactName: "P", price: 9000, timeline: "1 month", insured: true, enteredBy: by, receivedOn: "2026-11-20", submittedAt: serverTimestamp(), ...extra })
await t("board records a bid", assertSucceeds(boardBid(bob, "board-abc123", "bob@example.com")))
await t("board bid needs board- id", assertFails(boardBid(bob, "someuid", "bob@example.com")))
await t("board bid must name who entered it", assertFails(boardBid(bob, "board-abc124", "todd@example.com")))
await t("non-board can't record a bid", assertFails(boardBid(ann, "board-abc125", "ann@example.com")))
await t("vendor can't record a board bid", assertFails(boardBid(ven, "board-abc126", "ven@example.com")))
await t("board edits a recorded bid", assertSucceeds(updateDoc(doc(bob, "projects", "p1", "bids", "board-abc123"), { price: 8500, enteredBy: "bob@example.com", updatedAt: serverTimestamp() })))
await t("board updates a vendor's bid from an emailed revision", assertSucceeds(updateDoc(doc(bob, "projects", "p1", "bids", "ven"), { price: 75, quoteUrl: "https://example.com/rev2.pdf", updatedBy: "bob@example.com", updatedAt: serverTimestamp() })))
await t("board can't change a vendor bid's email", assertFails(updateDoc(doc(bob, "projects", "p1", "bids", "ven"), { email: "x@example.com", updatedBy: "bob@example.com", updatedAt: serverTimestamp() })))
await t("board update must name who changed it", assertFails(updateDoc(doc(bob, "projects", "p1", "bids", "ven"), { price: 70, updatedBy: "todd@example.com", updatedAt: serverTimestamp() })))
await t("non-board can't change a vendor's bid", assertFails(updateDoc(doc(ann, "projects", "p1", "bids", "ven"), { price: 1, updatedBy: "ann@example.com", updatedAt: serverTimestamp() })))
await t("board can't delete a vendor's bid", assertFails(deleteDoc(doc(bob, "projects", "p1", "bids", "ven"))))
await t("board deletes a recorded bid", assertSucceeds(deleteDoc(doc(bob, "projects", "p1", "bids", "board-abc123"))))
await t("non-board can't read projects", assertFails(getDoc(doc(ann, "projects", "p1"))))

// Property manager
const pm = env.authenticatedContext("pm", tok("pm@example.com")).firestore()
await t("non-board can't add a manager", assertFails(setDoc(doc(ann, "managers", "pm@example.com"), { name: "PM", addedBy: "ann@example.com", addedAt: serverTimestamp() })))
await t("pm before being added can't read projects", assertFails(getDoc(doc(pm, "projects", "p1"))))
await t("board adds a manager", assertSucceeds(setDoc(doc(todd, "managers", "pm@example.com"), { name: "PM", addedBy: "Todd@Example.com", addedAt: serverTimestamp() })))
await t("manager reads own entry", assertSucceeds(getDoc(doc(pm, "managers", "pm@example.com"))))
await t("manager reads roster", assertSucceeds(getDocs(collection(pm, "roster"))))
await t("manager reads the roll call", assertSucceeds(getDoc(doc(pm, "meetings", "2027-01-10"))))
await t("manager can't record on the roll call", assertFails(setDoc(doc(pm, "meetings", "2027-01-10"), { checked: { [LOT]: true } }, { merge: true })))
await t("manager creates a project", assertSucceeds(setDoc(doc(pm, "projects", "p2"), { title: "Fence", status: "proposed" })))
await t("manager reads all bids", assertSucceeds(getDocs(collectionGroup(pm, "bids"))))
await t("manager records a bid", assertSucceeds(setDoc(doc(pm, "projects", "p1", "bids", "board-pm0001"), { company: "Tile Co", contactName: "T", price: 500, enteredBy: "pm@example.com", submittedAt: serverTimestamp() })))
await t("manager opens a bid page", assertSucceeds(setDoc(doc(pm, "bidRequests", "p2"), { title: "Fence", open: true, closesAt: Timestamp.fromMillis(Date.now() + 864e5) })))
await t("manager marks a lot past due", assertSucceeds(setDoc(doc(pm, "lotStanding", LOT2), { pastDue: true, updatedBy: "pm@example.com", updatedAt: serverTimestamp() })))
await t("manager clears it", assertSucceeds(setDoc(doc(pm, "lotStanding", LOT2), { pastDue: false, updatedBy: "pm@example.com", updatedAt: serverTimestamp() })))
await t("manager lists members", assertSucceeds(getDocs(collection(pm, "members"))))
await t("manager can't approve an owner", assertFails(updateDoc(doc(pm, "members", "ann"), { status: "approved", lots: [LOT], decidedBy: "pm@example.com", decidedAt: serverTimestamp() })))
await t("manager can't change board settings", assertFails(setDoc(doc(pm, "settings", "board"), { electronicProxies: true }, { merge: true })))
await t("manager can't add a board member", assertFails(setDoc(doc(pm, "boardMembers", "pm@example.com"), { name: "PM", addedBy: "pm@example.com", addedAt: serverTimestamp() })))
await t("manager can't add a manager", assertFails(setDoc(doc(pm, "managers", "x@example.com"), { name: "X", addedBy: "pm@example.com", addedAt: serverTimestamp() })))
await t("manager can't record a paper proxy", assertFails(paper(pm, LOT2, "2027-01-10_pm")))
await t("board removes the manager", assertSucceeds(deleteDoc(doc(todd, "managers", "pm@example.com"))))
await t("removed manager can't read projects", assertFails(getDoc(doc(pm, "projects", "p1"))))

// Last seen
await t("anyone logged in stamps their own visit", assertSucceeds(setDoc(doc(ven, "visits", "ven@example.com"), { lastSeen: serverTimestamp() })))
await t("can't stamp someone else's visit", assertFails(setDoc(doc(ven, "visits", "ann@example.com"), { lastSeen: serverTimestamp() })))
await t("can't backdate a visit", assertFails(setDoc(doc(ven, "visits", "ven@example.com"), { lastSeen: Timestamp.fromMillis(0) })))
await t("can't add other fields", assertFails(setDoc(doc(ven, "visits", "ven@example.com"), { lastSeen: serverTimestamp(), x: 1 })))
await t("logged out can't stamp", assertFails(setDoc(doc(anon, "visits", "ven@example.com"), { lastSeen: serverTimestamp() })))
await t("board lists visits", assertSucceeds(getDocs(collection(todd, "visits"))))
await t("owner can't list visits", assertFails(getDocs(collection(ann, "visits"))))
await t("vendor can't read own visit", assertFails(getDoc(doc(ven, "visits", "ven@example.com"))))

// Board removal and lockout
await t("board declines ann", assertSucceeds(updateDoc(doc(todd, "members", "ann"), { status: "declined", lots: [], decidedBy: "Todd@Example.com", decidedAt: serverTimestamp() })))
await t("declined owner can't read roster", assertFails(getDocs(collection(ann, "roster"))))
await t("declined owner can't read proxies", assertFails(getDocs(collection(ann, "proxies"))))
await t("bob removes todd", assertSucceeds(deleteDoc(doc(bob, "boardMembers", "todd@example.com"))))
await t("removed board member can't read roster", assertFails(getDocs(collection(todd, "roster"))))
await t("todd no longer changes settings", assertFails(setDoc(doc(todd, "settings", "board"), { electronicProxies: false }, { merge: true })))
await t("bob can't remove himself (last one)", assertFails(deleteDoc(doc(bob, "boardMembers", "bob@example.com"))))

// Pool and marina code: maintenance and rental companies (bob is the board from here on)
const mx = env.authenticatedContext("mx", tok("Mx@example.com")).firestore()
const rc = env.authenticatedContext("rc", tok("rentals@example.com")).firestore()
const olive = env.authenticatedContext("olive", tok("olive@example.com")).firestore()
await env.withSecurityRulesDisabled(async (c) => {
  await setDoc(doc(c.firestore(), "members", "olive"), { email: "olive@example.com", name: "Olive", status: "approved", lots: [LOT] })
})
// A code change: the code and its log entry in one batch, the way the app writes them.
const change = (db, by, day, code, action = "added", extra = {}) => {
  const b = writeBatch(db)
  const log = doc(collection(db, "codeLog"))
  b.set(log, { action, startsOn: day, code, by, at: serverTimestamp() })
  b.set(doc(db, "poolCodes", day), { code, note: "", removed: action === "removed", updatedBy: by, updatedAt: serverTimestamp(), logId: log.id, ...extra })
  return b.commit()
}
const markSet = (db, by, day) => {
  const b = writeBatch(db)
  const log = doc(collection(db, "codeLog"))
  b.set(log, { action: "set", startsOn: day, code: "4821", by, at: serverTimestamp() })
  b.update(doc(db, "poolCodes", day), { setBy: by, setAt: serverTimestamp(), logId: log.id, updatedBy: by, updatedAt: serverTimestamp() })
  return b.commit()
}
await t("before being added, maintenance can't change the code", assertFails(change(mx, "Mx@example.com", "2027-05-01", "1111")))
await t("non-board can't add maintenance", assertFails(setDoc(doc(ann, "maintenance", "mx@example.com"), { name: "Mx", addedBy: "ann@example.com", addedAt: serverTimestamp() })))
await t("board adds maintenance", assertSucceeds(setDoc(doc(bob, "maintenance", "mx@example.com"), { name: "Mx", addedBy: "bob@example.com", addedAt: serverTimestamp() })))
await t("board adds a rental company", assertSucceeds(setDoc(doc(bob, "pmcs", "rentals@example.com"), { name: "Rentals Co", addedBy: "bob@example.com", addedAt: serverTimestamp() })))
await t("maintenance can't add a rental company", assertFails(setDoc(doc(mx, "pmcs", "x@example.com"), { name: "X", addedBy: "Mx@example.com", addedAt: serverTimestamp() })))
await t("rental company reads own entry", assertSucceeds(getDoc(doc(rc, "pmcs", "rentals@example.com"))))
await t("board adds a code", assertSucceeds(change(bob, "bob@example.com", "2026-10-01", "4821")))
await t("maintenance adds a code", assertSucceeds(change(mx, "Mx@example.com", "2027-05-01", "1111")))
await t("maintenance changes a code", assertSucceeds(change(mx, "Mx@example.com", "2027-05-01", "2222", "changed")))
await t("maintenance marks it set at the gates", assertSucceeds(markSet(mx, "Mx@example.com", "2026-10-01")))
await t("maintenance changes it today, already set at the gates", assertSucceeds(change(mx, "Mx@example.com", "2026-12-06", "5555", "added", { setBy: "Mx@example.com", setAt: serverTimestamp() })))
await t("can't backdate set at the gates", assertFails(updateDoc(doc(mx, "poolCodes", "2026-10-01"), { setAt: Timestamp.fromMillis(0) })))
await t("a change without a log entry is refused", assertFails(setDoc(doc(mx, "poolCodes", "2027-06-01"), { code: "3333", updatedBy: "Mx@example.com", updatedAt: serverTimestamp(), logId: "nope" })))
await t("a log entry for another code doesn't count", assertFails((() => {
  const b = writeBatch(mx)
  const log = doc(collection(mx, "codeLog"))
  b.set(log, { action: "added", startsOn: "2027-06-01", code: "0000", by: "Mx@example.com", at: serverTimestamp() })
  b.set(doc(mx, "poolCodes", "2027-06-01"), { code: "3333", updatedBy: "Mx@example.com", updatedAt: serverTimestamp(), logId: log.id })
  return b.commit()
})()))
await t("can't sign a change as someone else", assertFails(change(mx, "bob@example.com", "2027-06-01", "3333")))
await t("maintenance removes a code (kept, marked removed)", assertSucceeds(change(mx, "Mx@example.com", "2027-05-01", "2222", "removed")))
await t("nobody deletes a code", assertFails(deleteDoc(doc(bob, "poolCodes", "2027-05-01"))))
await t("maintenance reads the log", assertSucceeds(getDocs(query(collection(mx, "codeLog"), orderBy("at", "desc")))))
let firstLog = "x"
await env.withSecurityRulesDisabled(async (c) => { firstLog = (await getDocs(collection(c.firestore(), "codeLog"))).docs[0].id })
await t("nobody edits the log", assertFails(updateDoc(doc(bob, "codeLog", firstLog), { code: "9999" })))
await t("nobody deletes from the log", assertFails(deleteDoc(doc(bob, "codeLog", firstLog))))
await t("rental company reads the codes", assertSucceeds(getDocs(collection(rc, "poolCodes"))))
await t("rental company can't change a code", assertFails(change(rc, "rentals@example.com", "2027-07-01", "4444")))
await t("rental company can't read the log", assertFails(getDocs(collection(rc, "codeLog"))))
await t("rental company can't read the roster", assertFails(getDocs(collection(rc, "roster"))))
await t("rental company can't read meetings", assertFails(getDoc(doc(rc, "meetings", "2027-01-10"))))
await t("maintenance can't read the roster", assertFails(getDocs(collection(mx, "roster"))))
await t("maintenance can't read projects", assertFails(getDoc(doc(mx, "projects", "p1"))))
await t("owner reads the codes", assertSucceeds(getDocs(collection(olive, "poolCodes"))))
await t("owner can't change a code", assertFails(change(olive, "olive@example.com", "2027-07-01", "4444")))
await t("owner can't read the log", assertFails(getDocs(collection(olive, "codeLog"))))
await t("vendor can't read the codes", assertFails(getDocs(collection(ven, "poolCodes"))))
await t("anon can't read the codes", assertFails(getDocs(collection(anon, "poolCodes"))))
await t("board removes the rental company", assertSucceeds(deleteDoc(doc(bob, "pmcs", "rentals@example.com"))))
await t("removed rental company can't read the codes", assertFails(getDocs(collection(rc, "poolCodes"))))

console.log(`\n${n - failed}/${n} passed`)
await env.cleanup()
process.exit(failed ? 1 : 0)
