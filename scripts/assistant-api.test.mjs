// Runs the bridge's assistant API (MCP and plain HTTP, with assistant keys) and the code emails (apps-script/Code.gs)
// against the local Firestore emulator, with made-up people and codes. Never touches live data or a real mailbox.
//
//   npx firebase-tools emulators:exec --only firestore --project demo-iccodes "node scripts/assistant-api.test.mjs"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import vm from "node:vm"
import { createHash } from "node:crypto"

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
const UrlFetchApp = {
  fetch(url, o = {}) {
    if (url.startsWith("https://identitytoolkit.googleapis.com/")) {
      // The test's ID tokens are "token:<uid>:<email>".
      const [, uid, em] = JSON.parse(o.payload).idToken.split(":")
      const text = JSON.stringify({ users: [{ localId: uid, email: em, emailVerified: true }] })
      return { getResponseCode: () => 200, getContentText: () => text }
    }
    // Reads "as the caller" go to the emulator as admin here; firestore.rules are checked in rules.test.mjs.
    url = url.replace("https://firestore.googleapis.com/v1", FS)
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
  UrlFetchApp, PropertiesService, MailApp,
  LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
  ScriptApp: { WeekDay: { MONDAY: "MONDAY" }, getOAuthToken: () => "owner" },
  Utilities: {
    formatDate: (d) => d.toISOString().slice(0, 10),
    getUuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, "0")}`,
    computeDigest: (_, v) => [...createHash("sha256").update(v).digest()].map((b) => (b > 127 ? b - 256 : b)),
    DigestAlgorithm: { SHA_256: "SHA_256" }, Charset: { UTF_8: "UTF-8" },
  },
  ContentService: { createTextOutput: (t) => ({ text: t, setMimeType() { return this } }), MimeType: { JSON: "json" } },
  Session: { getEffectiveUser: () => ({ getEmail: () => "HOA@example.com" }) },
  Logger: { log() {} },
  console,
})
vm.runInContext(src + "\n;globalThis.__api = { codeEmailRun, codeDay, codeRecipients, doPost, doGet }", ctx)
const api = ctx.__api

// --- Dates
t("reads 'June 1, 2027'", api.codeDay("June 1, 2027", "2026-12-19") === "2027-06-01")
t("a month means its next 1st", api.codeDay("May", "2026-12-19") === "2027-05-01")
t("this month counts", api.codeDay("December 28", "2026-12-19") === "2026-12-28")
t("reads 'today', ISO and US dates", api.codeDay("today", "2026-12-19") === "2026-12-19" && api.codeDay("2027-07-01", "2026-12-19") === "2027-07-01" && api.codeDay("7/1/2027", "2026-12-19") === "2027-07-01")
t("no Feb 30", api.codeDay("February 30", "2026-12-19") === null)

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

// --- Web app helpers
const post = (body, key) => JSON.parse(api.doPost({ postData: { contents: JSON.stringify(body) }, parameter: key ? { key } : {} }).text)
const site = (action, params, who) => post({ action, idToken: `token:${who.uid}:${who.email}`, ...params })
const sam = { uid: "sam", email: "sam@gmail.com" }
const owner1 = { uid: "u1", email: "owner1@example.com" }

// --- Assistant keys
t("an owner can't create a key", site("createAssistantKey", { label: "Muse" }, owner1).error === "not-allowed")
const made = site("createAssistantKey", { label: "Muse" }, sam)
const key = made.result?.key
t("a keeper creates a key, shown once", /^ick_[0-9a-f]{64}$/.test(key) && made.result.item.label === "Muse")
const days = (Date.parse(made.result.item.expires) - Date.now()) / 864e5
t("a key expires in 90 days", days > 89.9 && days <= 90)
t("only the key's hash is stored", ![...props.values()].some((v) => v.includes(key)) && [...props.keys()].some((k) => k.startsWith("AKEY_")))
t("the keeper's keys list without the key", JSON.stringify(site("assistantKeys", {}, sam).result.keys.map((k) => k.label)) === '["Muse"]' && !JSON.stringify(site("assistantKeys", {}, sam)).includes(key))

// --- Plain HTTP
t("no key: refused", post({ action: "codes.list" }).error === "bad-key")
t("a made-up key: refused", post({ action: "codes.list", key: "ick_" + "0".repeat(64) }).error === "bad-key")
const listed = post({ action: "codes.list", key })
t("list: the code in use", listed.ok && listed.result.current.code === "1111" && listed.result.upcoming.length === 0)
t("GET ?key= reads the codes", JSON.parse(api.doGet({ parameter: { key } }).text).result.current.code === "1111")
const s1 = post({ action: "codes.save", key, starts_on: plus(3), code: "2222" })
const c3 = get(`poolCodes/${plus(3)}`)
t("save adds a code", s1.ok && s1.result.changed && c3?.code.stringValue === "2222")
t("written like the site: startsOn, updatedBy, logId, updatedAt, not set", c3.startsOn.stringValue === plus(3) && c3.updatedBy.stringValue === "sam@gmail.com" && c3.logId && c3.updatedAt.timestampValue && !c3.setAt && c3.removed.booleanValue === false)
const log1 = list("codeLog")
const alert = sentMail.at(-1)
t("each change emails the board, the property manager and the key's owner", sentMail.length === 1 && /changed by Muse/.test(alert.subject) && alert.to.split(",").sort().join() === "pat@example.com,sam@gmail.com,todd@example.com" && /Saved 2222/.test(alert.body) && /revoke/.test(alert.body))
t("the answer says the board was told", /board and the property manager were emailed/.test(s1.result.message))
t("logged, by assistant", log1.length === 1 && log1[0].via.stringValue === "assistant" && log1[0].by.stringValue === "sam@gmail.com" && log1[0].action.stringValue === "added" && log1[0].at.timestampValue)
const past = post({ action: "codes.save", key, starts_on: plus(-5), code: "4444" })
t("an earlier day can be recorded too", past.ok && get(`poolCodes/${plus(-5)}`)?.code.stringValue === "4444")
const fixed = post({ action: "codes.save", key, starts_on: plus(-30), code: "1112" })
t("the code in use can be corrected in place", fixed.ok && /was 1111/.test(fixed.result.message) && get(`poolCodes/${plus(-30)}`).code.stringValue === "1112")
post({ action: "codes.save", key, starts_on: plus(-30), code: "1111" })
post({ action: "codes.remove", key, starts_on: plus(-5) })
http("delete", `${DOCS}/poolCodes/${plus(-5)}`, { headers: admin })
for (const l of list("codeLog").length ? JSON.parse(http("get", `${DOCS}/codeLog?pageSize=300`, { headers: admin }).text).documents : []) if (l.fields.code.stringValue !== "2222") http("delete", `${FS}/${l.name}`, { headers: admin })
sentMail.length = 1
props.forEach((v, k) => { if (k.startsWith("AUSE_")) props.delete(k) })
t("a bad code is refused", post({ action: "codes.save", key, starts_on: plus(3), code: "12 34" }).error === "bad-request")
t("the same code again: no change, no email", post({ action: "codes.save", key, starts_on: plus(3), code: "2222" }).result.changed === false && list("codeLog").length === 1 && sentMail.length === 1)
t("today's code that's already in use: no change", post({ action: "codes.save", key, starts_on: "today", code: "1111" }).result.changed === false && get(`poolCodes/${today}`) === null)

// --- MCP
const rpc = (method, params, id = 1) => post({ jsonrpc: "2.0", id, method, params }, key)
const init = rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } })
t("MCP initialize", init.result.protocolVersion === "2025-06-18" && init.result.capabilities.tools && /sam@gmail.com/.test(init.result.instructions))
t("MCP notification gets no answer", JSON.stringify(post({ jsonrpc: "2.0", method: "notifications/initialized" }, key)) === "{}")
t("MCP bad key: error", post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "nope").error.code === -32001)
t("MCP tools/list", JSON.stringify(rpc("tools/list").result.tools.map((x) => x.name)) === '["get_pool_codes","save_pool_code","remove_pool_code"]')
const call = (name, args) => rpc("tools/call", { name, arguments: args }).result
t("MCP get_pool_codes", call("get_pool_codes", {}).structuredContent.upcoming[0].code === "2222")
const ch = call("save_pool_code", { starts_on: plus(3), code: "2223", note: "Changed early" })
t("MCP save changes a code", !ch.isError && /was 2222/.test(ch.structuredContent.message) && get(`poolCodes/${plus(3)}`).code.stringValue === "2223" && get(`poolCodes/${plus(3)}`).note.stringValue === "Changed early")
call("save_pool_code", { starts_on: plus(40), code: "3333" })
const rm = call("remove_pool_code", { starts_on: plus(40) })
t("MCP remove", /Removed 3333/.test(rm.structuredContent.message) && get(`poolCodes/${plus(40)}`).removed.booleanValue === true)
t("MCP error comes back as a tool error", call("remove_pool_code", { starts_on: plus(41) }).isError === true)
t("MCP set_at_gates only for today", call("save_pool_code", { starts_on: plus(60), code: "5151", set_at_gates: true }).isError === true)
t("MCP batch", post([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }], key).length === 2)

// Revoking, and leaving the keepers, both stop the key
const extra = site("createAssistantKey", { label: "Spare" }, sam).result
site("revokeAssistantKey", { id: extra.item.id }, sam)
t("a revoked key stops working", post({ action: "codes.list", key: extra.key }).error === "bad-key")
t("someone else can't revoke your key", (site("revokeAssistantKey", { id: made.result.item.id }, owner1), post({ action: "codes.list", key }).ok))
http("delete", `${DOCS}/maintenance/sam@gmail.com`, { headers: admin })
t("removed from maintenance: key stops working", post({ action: "codes.list", key }).error === "not-allowed")
put("maintenance/sam@gmail.com", { name: "Sam" })

// An expired key stops working
const old = site("createAssistantKey", { label: "Old" }, sam).result
const oldProp = [...props.entries()].find(([, v]) => JSON.parse(v).id === old.item.id)
props.set(oldProp[0], JSON.stringify({ ...JSON.parse(oldProp[1]), expires: new Date(Date.now() - 1000).toISOString() }))
t("an expired key stops working, and says so", post({ action: "codes.list", key: old.key }).error === "bad-key" && /expired/.test(post({ action: "codes.list", key: old.key }).message))
site("revokeAssistantKey", { id: old.item.id }, sam)

// --- Code emails
let run = api.codeEmailRun(true)
t("first run: the code in use counts as sent; the one starting in 3 days goes to everyone", run.sent.length === 5 && run.sent.every((m) => /New pool and marina code from/.test(m.subject) && /open with 2223/.test(m.body) && !/now open with/.test(m.body)))
const codeMails = () => sentMail.filter((m) => !/changed by/.test(m.subject))
t("mail goes to one person at a time", codeMails().length === 5 && codeMails().every((m) => !m.bcc && !m.cc && !m.to.includes(",") && m.name === "Island Creek HOA"))
t("Cove member's email says their dues date", /dues are paid through/.test(run.sent.find((m) => m.email === "paid@example.com").body))
post({ action: "codes.save", key, starts_on: plus(60), code: "5151" })
run = api.codeEmailRun(true)
t("codes beyond the notice window wait", run.sent.length === 0 && !codeMails().some((m) => /5151/.test(m.body)))
run = api.codeEmailRun(true)
t("second run sends nothing new", run.sent.length === 0)

// A newcomer gets the code in use and the next one
put("pmcs/new@example.com", { name: "New Rentals" })
run = api.codeEmailRun(true)
t("a new rental company gets the code in use and the next one, in one email", run.sent.length === 1 && run.sent[0].email === "new@example.com" && /1111/.test(run.sent[0].body) && /2223/.test(run.sent[0].body) && run.sent[0].subject === "Pool and marina codes")

// The code in use changes today (and is set at the gates): everyone hears, with what it replaces
const today8080 = post({ action: "codes.save", key, starts_on: "today", code: "8080", set_at_gates: true })
const t8 = get(`poolCodes/${today}`)
t("set_at_gates records it as set, with a 'set' log entry", today8080.ok && t8.setAt?.timestampValue && t8.setBy.stringValue === "sam@gmail.com" && list("codeLog").some((l) => l.action.stringValue === "set" && l.code.stringValue === "8080"))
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
const before = codeMails().length
run = api.codeEmailRun(false)
t("preview sends nothing and records nothing", codeMails().length === before && run.sent.length > 0 && api.codeEmailRun(false).sent.length === run.sent.length)

// Daily limits on assistant changes
const useKey = [...props.keys()].find((k) => k.startsWith("AUSE_"))
const use = JSON.parse(props.get(useKey))
props.set(useKey, JSON.stringify({ ...use, keys: { ...use.keys, [made.result.item.id]: 10 } }))
const capped = post({ action: "codes.save", key, starts_on: plus(9), code: "9090" })
t("a key stops at 10 changes a day", capped.error === "limit" && get(`poolCodes/${plus(9)}`) === null)
const second = site("createAssistantKey", { label: "Second" }, sam).result
props.set(useKey, JSON.stringify({ total: 20, keys: {} }))
t("all keys together stop at 20 a day", post({ action: "codes.save", key: second.key, starts_on: plus(9), code: "9090" }).error === "limit")
t("MCP: the limit comes back as a tool error", rpc("tools/call", { name: "save_pool_code", arguments: { starts_on: plus(9), code: "9090" } }).result.isError === true)
t("reading still works at the limit", post({ action: "codes.list", key }).ok)
props.set("AUSE_2000-01-01", "{}")
props.set(useKey, JSON.stringify({ total: 0, keys: {} }))
post({ action: "codes.save", key, starts_on: plus(9), code: "9090" })
t("old day counters are cleared", !props.has("AUSE_2000-01-01"))

// Someone who asked to stop
props.set("CODE_MAIL_OFF", "Owner1@example.com, nobody@example.com")
t("people listed in CODE_MAIL_OFF get no code emails", !api.codeRecipients(today).some((p) => p.email === "owner1@example.com"))
props.delete("CODE_MAIL_OFF")

// The web app can't start any of it
for (const action of ["sendCodeEmails", "codeEmailRun", "apiSaveCode"]) {
  let code = ""
  try { vm.runInContext(`route({ action: '${action}' })`, ctx) } catch (e) { code = e.code }
  t(`${action} not reachable through the web app`, code === "bad-request")
}

console.log(`\n${n - failed}/${n} passed`)
process.exit(failed ? 1 : 0)
