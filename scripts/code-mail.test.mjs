// Runs the bridge's pool code email features (apps-script/Code.gs: handleCodeEmail, readCodeInbox, codeEmailRun) against
// the local Firestore emulator, with made-up people and codes. Never touches live data or a real mailbox.
//
//   npx firebase-tools emulators:exec --only firestore --project demo-iccodes "node scripts/code-mail.test.mjs"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import vm from "node:vm"

const PROJECT = "demo-iccodes"
const FS = "http://127.0.0.1:8080/v1"
const DOCS = `${FS}/projects/${PROJECT}/databases/(default)/documents`
let n = 0, failed = 0
const t = (name, ok) => { n++; if (ok) console.log("ok  ", name); else { failed++; console.log("FAIL", name) } }

function http(method, url, { headers = {}, body } = {}) {
  const args = ["-s", "-X", method.toUpperCase(), "-w", "\n%{http_code}"]
  for (const [k, v] of Object.entries(headers)) args.push("-H", `${k}: ${v}`)
  if (body !== undefined) args.push("-H", "Content-Type: application/json", "--data-binary", body)
  const out = execFileSync("curl", [...args, url], { encoding: "utf8" })
  const i = out.lastIndexOf("\n")
  return { code: Number(out.slice(i + 1)), text: out.slice(0, i) }
}
const admin = { Authorization: "Bearer owner" }
const put = (path, fields) => http("patch", `${DOCS}/${path}`, {
  headers: admin,
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === "boolean" ? { booleanValue: v } : { stringValue: v }])) }),
})
const get = (path) => { const r = http("get", `${DOCS}/${path}`, { headers: admin }); return r.code === 200 ? JSON.parse(r.text).fields : null }
const list = (c) => (JSON.parse(http("get", `${DOCS}/${c}?pageSize=300`, { headers: admin }).text).documents || []).map((d) => d.fields)

const iso = (d) => d.toISOString().slice(0, 10)
const plus = (days) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + days); return iso(d) }
const today = iso(new Date())

// --- Apps Script stand-ins
const props = new Map()
const PropertiesService = { getScriptProperties: () => ({
  getProperty: (k) => props.has(k) ? props.get(k) : null,
  setProperty: (k, v) => { if (String(v).length > 9000) throw new Error("property too large " + k); props.set(k, String(v)) },
  deleteProperty: (k) => props.delete(k),
  getProperties: () => Object.fromEntries(props),
}) }
const sentMail = []
let quota = 100
const MailApp = {
  sendEmail: (o) => { quota--; sentMail.push(o) },
  getRemainingDailyQuota: () => quota,
}
const replies = []
let inboxMessages = []
const GmailApp = {
  search: () => [{ getMessages: () => inboxMessages.map((m) => ({
    getId: () => m.id, getFrom: () => m.from, getTo: () => m.to ?? "HOA <hoa+codes@example.com>", getCc: () => "",
    getSubject: () => m.subject ?? "Pool codes", getPlainBody: () => m.body,
    getRawContent: () => (m.headers ?? "") + "\r\nSubject: x\r\n\r\n" + m.body,
    reply: (body, opts) => replies.push({ to: m.from, body, opts }),
  })) }],
}
const UrlFetchApp = {
  fetch(url, o = {}) {
    if (!url.startsWith(FS)) throw new Error("unexpected fetch " + url)
    const r = http(o.method || "get", url, { headers: { Authorization: "Bearer owner" }, body: o.payload })
    return { getResponseCode: () => r.code, getContentText: () => r.text }
  },
}
let uuid = 0
const src = readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8")
  .replace("const PROJECT_ID = 'island-creek-hoa'", `const PROJECT_ID = '${PROJECT}'`)
  .replace("const FIRESTORE_URL = 'https://firestore.googleapis.com/v1'", `const FIRESTORE_URL = '${FS}'`)
const ctx = vm.createContext({
  UrlFetchApp, PropertiesService, MailApp, GmailApp,
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
  ScriptApp: { WeekDay: { MONDAY: "MONDAY" }, getOAuthToken: () => "owner" },
  Utilities: { formatDate: (d) => d.toISOString().slice(0, 10), getUuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, "0")}` },
  Session: { getEffectiveUser: () => ({ getEmail: () => "HOA@example.com" }) },
  Logger: { log() {} },
  console,
})
vm.runInContext(src + "\n;globalThis.__api = { handleCodeEmail, readCodeInbox, codeEmailRun, parseCodeLine, codeDay, senderAuthenticated, codeInboxAddress, codeRecipients }", ctx)
const api = ctx.__api

const gmailAuth = (domain) => `Authentication-Results: mx.google.com;\r\n       dkim=pass header.i=@${domain} header.s=20230601 header.b=abc;\r\n       spf=pass smtp.mailfrom=x@${domain};\r\n       dmarc=pass (p=NONE sp=QUARANTINE dis=NONE) header.from=${domain}`

// --- Parsing
t("inbox address is the +codes address", api.codeInboxAddress("hoa@example.com") === "hoa+codes@example.com")
const p1 = api.parseCodeLine("June 1, 2027: 1234", "2026-12-19")
t("reads 'June 1, 2027: 1234'", p1.startsOn === "2027-06-01" && p1.code === "1234")
t("a month means its next 1st", api.parseCodeLine("May: 4321", "2026-12-19").startsOn === "2027-05-01")
t("this month counts", api.parseCodeLine("December 28 5555", "2026-12-19").startsOn === "2026-12-28")
t("reads 'today: 9999'", api.parseCodeLine("today: 9999", "2026-12-19").startsOn === "2026-12-19")
t("reads ISO and US dates", api.parseCodeLine("2027-07-01 7777", "2026-12-19").startsOn === "2027-07-01" && api.parseCodeLine("7/1/2027 = 7777", "2026-12-19").startsOn === "2027-07-01")
t("reads a sentence", api.parseCodeLine("The code for June 15 is 2468", "2026-12-19").startsOn === "2027-06-15")
t("reads 'remove July 1'", api.parseCodeLine("remove July 1", "2026-12-19").remove === true)
t("'June 1' alone isn't code 1", api.parseCodeLine("June 1", "2026-12-19").unclear === true)
t("a greeting is ignored", api.parseCodeLine("Hi there, here are the codes", "2026-12-19") === null && api.parseCodeLine("Thanks, Sam", "2026-12-19") === null)
t("no Feb 30", api.codeDay("February 30", "2026-12-19") === null)

// --- Sender check
t("DMARC pass for the sender's domain", api.senderAuthenticated(gmailAuth("gmail.com"), "sam@gmail.com"))
t("another domain's pass doesn't count", !api.senderAuthenticated(gmailAuth("evil.com"), "sam@gmail.com"))
t("a look-alike domain doesn't count", !api.senderAuthenticated(gmailAuth("gmail.com.evil.net"), "sam@gmail.com"))
t("failed DMARC and DKIM don't count", !api.senderAuthenticated("Authentication-Results: mx.google.com;\r\n dkim=fail header.i=@gmail.com; dmarc=fail header.from=gmail.com", "sam@gmail.com"))
t("a header not from Google doesn't count", !api.senderAuthenticated("Authentication-Results: evil.example; dmarc=pass header.from=gmail.com", "sam@gmail.com"))

// --- People
put("maintenance/sam@gmail.com", { name: "Sam" })
put("boardMembers/todd@example.com", { name: "Todd" })
put("managers/pat@example.com", { name: "Pat" })
put("members/u1", { email: "Owner1@Example.com", status: "approved" })
put("members/u2", { email: "asked@example.com", status: "pending" })
put("members/u3", { email: "vendor@example.com", status: "blocked", kind: "vendor" })
put("members/u4", { email: "todd@example.com", status: "approved" })
put("pmcs/rentals@example.com", { name: "Beach Rentals" })
put("coveMembers/paid@example.com", { name: "Paid", paidThrough: plus(10) })
put("coveMembers/lapsed@example.com", { name: "Lapsed", paidThrough: plus(-1) })
put("coveMembers/unpaid@example.com", { name: "Unpaid", paidThrough: "" })
put("poolCodes/" + plus(-30), { code: "1111", startsOn: plus(-30), updatedBy: "x", removed: false, note: "", setBy: "sam@gmail.com" })

const people = api.codeRecipients(today)
const kinds = Object.fromEntries(people.map((p) => [p.email, p.kind]))
t("recipients: owners, board, manager, rental company, paid-up Cove", JSON.stringify(Object.keys(kinds).sort()) === JSON.stringify(["owner1@example.com", "paid@example.com", "pat@example.com", "rentals@example.com", "todd@example.com"]))
t("no maintenance, pending owners, vendors or lapsed Cove members", !kinds["sam@gmail.com"] && !kinds["asked@example.com"] && !kinds["vendor@example.com"] && !kinds["lapsed@example.com"] && !kinds["unpaid@example.com"])

// --- Email in
const email = (body, extra = {}) => ({ from: "Sam <sam@gmail.com>", subject: "Codes", body, headers: gmailAuth("gmail.com"), ...extra })
t("a stranger gets no reply and changes nothing", api.handleCodeEmail({ ...email(`${plus(3)}: 2222`), from: "x@gmail.com" }).reply === null && get(`poolCodes/${plus(3)}`) === null)
const forged = api.handleCodeEmail(email(`${plus(3)}: 2222`, { headers: gmailAuth("evil.com") }))
t("a forged From changes nothing and says so", /Nothing changed/.test(forged.reply) && get(`poolCodes/${plus(3)}`) === null)

const r1 = api.handleCodeEmail(email(`Hi,\n\n${plus(3)}: 2222\n${plus(40)} 3333\nJune 1\n\nThanks\nSam\n\nOn Mon, Dec 1, 2026 at 9:00 AM HOA wrote:\n> ${plus(50)}: 9999`))
const c3 = get(`poolCodes/${plus(3)}`)
t("keeper's email adds the codes", c3?.code.stringValue === "2222" && get(`poolCodes/${plus(40)}`)?.code.stringValue === "3333")
t("quoted reply is ignored", get(`poolCodes/${plus(50)}`) === null)
t("written like the site: startsOn, updatedBy, logId, updatedAt, not set", c3.startsOn.stringValue === plus(3) && c3.updatedBy.stringValue === "sam@gmail.com" && c3.logId && c3.updatedAt.timestampValue && !c3.setAt && c3.removed.booleanValue === false)
const log = list("codeLog")
t("each change logged, by email", log.length === 2 && log.every((l) => l.via.stringValue === "email" && l.by.stringValue === "sam@gmail.com" && l.action.stringValue === "added" && l.at.timestampValue))
t("log entry matches the code's logId", log.some((l) => l.startsOn.stringValue === plus(3) && get(`codeLog/${c3.logId.stringValue}`)))
t("reply lists what was saved, what it couldn't read and the schedule", /Saved:/.test(r1.reply) && /2222/.test(r1.reply) && /Couldn't read this line:\n- June 1/.test(r1.reply) && /In use now: 1111/.test(r1.reply))

const r2 = api.handleCodeEmail(email(`${plus(3)}: 2223\nremove ${plus(40)}\n${plus(-5)}: 4444`))
t("change and remove", get(`poolCodes/${plus(3)}`).code.stringValue === "2223" && get(`poolCodes/${plus(40)}`).removed.booleanValue === true)
t("a past date is left alone", get(`poolCodes/${plus(-5)}`) === null && /already passed/.test(r2.reply))
t("reply says what it replaced", /\(was 2222\)/.test(r2.reply) && /Removed 3333/.test(r2.reply))
const r3 = api.handleCodeEmail(email("Can you send me the schedule?"))
t("no code: reply explains, changes nothing, shows the schedule", /there's no code in this email/.test(r3.reply) && r3.changes.length === 0 && /2223/.test(r3.reply))
const r4 = api.handleCodeEmail(email("", { subject: `Re: ${plus(3)}: 2223` }))
t("a code already saved: says so", /already saved/.test(r4.reply) && r4.changes.length === 0)

const r5 = api.handleCodeEmail(email("today: 1111"))
t("today's code that's already in use: no change", r5.changes.length === 0 && /already the code in use/.test(r5.reply) && get(`poolCodes/${today}`) === null)

// --- Inbox trigger
inboxMessages = [
  { id: "m1", from: "Sam <sam@gmail.com>", headers: gmailAuth("gmail.com"), body: `${plus(60)}: 5151` },
  { id: "m2", from: "HOA <hoa@example.com>", body: `${plus(61)}: 5252` },
  { id: "m3", from: "Sam <sam@gmail.com>", to: "HOA <hoa@example.com>", headers: gmailAuth("gmail.com"), body: `${plus(62)}: 5353` },
]
api.readCodeInbox()
t("inbox: keeper's email applied and answered, to the +codes address", get(`poolCodes/${plus(60)}`)?.code.stringValue === "5151" && replies.length === 1 && replies[0].opts.replyTo === "hoa+codes@example.com")
t("inbox: own replies and mail to the plain address ignored", get(`poolCodes/${plus(61)}`) === null && get(`poolCodes/${plus(62)}`) === null)
api.readCodeInbox()
t("inbox: each message handled once", replies.length === 1)

// --- Code emails
let run = api.codeEmailRun(true)
t("first run: the code in use counts as sent; the one starting in 3 days goes to everyone", run.sent.length === 5 && run.sent.every((m) => /New pool and marina code from/.test(m.subject) && /open with 2223/.test(m.body) && !/now open with/.test(m.body)))
t("mail goes to one person at a time", sentMail.length === 5 && sentMail.every((m) => !m.bcc && !m.cc && m.name === "Island Creek HOA"))
t("Cove member's email says their dues date", /dues are paid through/.test(run.sent.find((m) => m.email === "paid@example.com").body))
t("codes beyond the notice window wait", !sentMail.some((m) => /5151/.test(m.body)))
run = api.codeEmailRun(true)
t("second run sends nothing new", run.sent.length === 0)

// A newcomer gets the code in use and the next one
put("pmcs/new@example.com", { name: "New Rentals" })
run = api.codeEmailRun(true)
t("a new rental company gets the code in use and the next one, in one email", run.sent.length === 1 && run.sent[0].email === "new@example.com" && /1111/.test(run.sent[0].body) && /2223/.test(run.sent[0].body) && run.sent[0].subject === "Pool and marina codes")

// The code in use changes today: everyone hears, with what it replaces
api.handleCodeEmail(email("today: 8080"))
run = api.codeEmailRun(true)
t("change today goes to everyone at once", run.sent.length === 6 && run.sent.every((m) => /8080/.test(m.body)))
t("those who had the old code are told what it replaces", /It replaces 1111/.test(run.sent.find((m) => m.email === "todd@example.com").body))

// A Cove member's dues don't cover a code
put(`poolCodes/${plus(4)}`, { code: "4040", startsOn: plus(4), updatedBy: "x", removed: false })
put("coveMembers/paid@example.com", { name: "Paid", paidThrough: plus(3) })
run = api.codeEmailRun(true)
t("Cove member doesn't get a code past their dues", run.sent.length === 5 && !run.sent.some((m) => m.email === "paid@example.com"))

// Daily limit: the rest wait for the next run
put(`poolCodes/${plus(5)}`, { code: "5050", startsOn: plus(5), updatedBy: "x", removed: false })
quota = 8 // 5 kept back
run = api.codeEmailRun(true)
t("stops at the daily limit, keeping a reserve", run.sent.length === 3 && run.waiting.length === 2)
t("status shows who's waiting", JSON.parse(props.get("CODE_MAIL_STATUS")).waiting === 2)
quota = 100
run = api.codeEmailRun(true)
t("the rest go on the next run", run.sent.length === 2 && run.waiting.length === 0)

// Preview sends nothing
put(`poolCodes/${plus(2)}`, { code: "2020", startsOn: plus(2), updatedBy: "x", removed: false })
const before = sentMail.length
run = api.codeEmailRun(false)
t("preview sends nothing and records nothing", sentMail.length === before && run.sent.length > 0 && api.codeEmailRun(false).sent.length === run.sent.length)

// Someone who asked to stop
props.set("CODE_MAIL_OFF", "Owner1@example.com, nobody@example.com")
t("people listed in CODE_MAIL_OFF get no code emails", !api.codeRecipients(today).some((p) => p.email === "owner1@example.com"))
props.delete("CODE_MAIL_OFF")

// The web app can't start any of it
for (const action of ["readCodeInbox", "sendCodeEmails", "handleCodeEmail"]) {
  let code = ""
  try { vm.runInContext(`route({ action: '${action}' })`, ctx) } catch (e) { code = e.code }
  t(`${action} not reachable through the web app`, code === "bad-request")
}

console.log(`\n${n - failed}/${n} passed`)
process.exit(failed ? 1 : 0)
