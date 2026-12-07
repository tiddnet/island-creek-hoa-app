// Runs the bridge's weekly roster refresh (apps-script/Code.gs, refreshRoster) against the local Firestore
// emulator, with a made-up county answer. Never touches live data or the county's server.
//
//   npx firebase-tools emulators:exec --only firestore --project demo-icroster "node scripts/roster-refresh.test.mjs"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import vm from "node:vm"

const PROJECT = "demo-icroster"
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

// Made-up parcels in the shape Dare County's WFS returns (no real owners).
let county = {
  layers: ["Production:tax_polygons23", "Production:tax_polygons24", "Production:tax_grid"],
  features: [
    { propertyaddress: "100 ISLAND CREEK DR", own1: "SMITH, ANN B", own2: "" },
    { propertyaddress: "102 ISLAND CREEK DR", own1: "NEW BUYER LLC", own2: null },
    { propertyaddress: "104 ISLAND CREEK CT", own1: "O'BRIEN, D'ARCY", own2: "MCDONALD, 3RD JO" },
    { propertyaddress: "106 ISLAND CREEK CT", own1: "BRAND NEW LOT", own2: "" },
    { propertyaddress: "0 ISLAND CREEK DR", own1: "ISLAND CREEK HOMEOWNERS ASSOC", own2: "" },
    { propertyaddress: "200 WEAKFISH DR", own1: "NOT OURS", own2: "" },
  ],
}
let countyDown = false
const mail = []
let token = "owner"

const UrlFetchApp = {
  fetch(url, o = {}) {
    let r
    if (url.startsWith("https://gs.darecountync.gov/")) {
      if (countyDown) r = { code: 503, text: "down" }
      else if (url.includes("GetCapabilities")) r = { code: 200, text: county.layers.map((l) => `<Name>${l}</Name>`).join("") }
      else r = { code: 200, text: JSON.stringify({ features: county.features.map((properties) => ({ properties })) }), url }
      county.lastUrl = url
    } else if (url.startsWith(FS)) {
      // A Google token without project access reaches the rules like a stranger's request, so it goes without one.
      const auth = o.headers.Authorization === "Bearer owner" ? { Authorization: "Bearer owner" } : {}
      r = http(o.method || "get", url, { headers: auth, body: o.payload })
    } else throw new Error("unexpected fetch " + url)
    return { getResponseCode: () => r.code, getContentText: () => r.text }
  },
}
const src = readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8")
  .replace("const PROJECT_ID = 'island-creek-hoa'", `const PROJECT_ID = '${PROJECT}'`)
  .replace("const FIRESTORE_URL = 'https://firestore.googleapis.com/v1'", `const FIRESTORE_URL = '${FS}'`)
const ctx = vm.createContext({
  UrlFetchApp,
  ScriptApp: { WeekDay: { MONDAY: "MONDAY" }, getOAuthToken: () => token },
  Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) },
  Session: { getEffectiveUser: () => ({ getEmail: () => "hoa@example.com" }) },
  MailApp: { sendEmail: (to, subject, body) => mail.push({ to, subject, body }) },
  Logger: { log() {} },
  console,
})
vm.runInContext(src + "\n;globalThis.__api = { refreshRoster, previewRosterUpdate, pyTitle, rosterSlug }", ctx)
const api = ctx.__api

// The roster as seed_roster.py leaves it.
const seed = (slug, fields) => http("patch", `${DOCS}/roster/${slug}`, {
  headers: admin,
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === "number" ? { integerValue: String(v) } : v === null ? { nullValue: null } : { stringValue: v }])) }),
})
seed("100-island-creek-dr", { address: "100 Island Creek Dr", owner: "Smith, Ann B", house: "Sea Breeze", order: 0, verifiedOn: "2026-12-01" })
seed("102-island-creek-dr", { address: "102 Island Creek Dr", owner: "Old Owner, Pat", house: null, order: 1, verifiedOn: "2026-12-01" })
seed("104-island-creek-ct", { address: "104 Island Creek Ct", owner: "O'Brien, D'Arcy & Mcdonald, 3Rd Jo", house: null, order: 2, verifiedOn: "2026-12-01" })
seed("108-island-creek-ct", { address: "108 Island Creek Ct", owner: "Gone, Lot", house: null, order: 3, verifiedOn: "2026-12-01" })
// Contact info owners shared in the directory: on the lot whose owner changes, on an unchanged lot, and on both.
const share = (uid, name, lots) => http("patch", `${DOCS}/contacts/${uid}`, {
  headers: admin,
  body: JSON.stringify({ fields: { name: { stringValue: name }, lots: { arrayValue: { values: lots.map((l) => ({ stringValue: l })) } }, phone: { stringValue: "252-555-0100" } } }),
})
share("pat", "Pat Old", ["102 Island Creek Dr"])
share("ann", "Ann Smith", ["100 Island Creek Dr"])
share("sam", "Sam Both", ["100 Island Creek Dr", "102 Island Creek Dr"])
const hasContact = (uid) => http("get", `${DOCS}/contacts/${uid}`, { headers: admin }).code === 200
const get = (slug) => JSON.parse(http("get", `${DOCS}/roster/${slug}`, { headers: admin }).text).fields
const today = new Date().toISOString().slice(0, 10)

t("pyTitle matches Python's str.title()", api.pyTitle("O'BRIEN, D'ARCY & MCDONALD, 3RD JO") === "O'Brien, D'Arcy & Mcdonald, 3Rd Jo")
t("slug matches seed_roster.py", api.rosterSlug("104 Island Creek Ct") === "104-island-creek-ct")

// Preview writes nothing
const p = api.previewRosterUpdate()
t("preview finds the one owner change", p.changes.length === 1 && p.changes[0].startsWith("102 Island Creek Dr: Old Owner, Pat -> New Buyer Llc"))
t("preview writes nothing", get("102-island-creek-dr").owner.stringValue === "Old Owner, Pat")
t("preview lists the contact info it would remove, removes nothing", p.cleared.length === 2 && hasContact("pat") && hasContact("sam"))
t("uses the newest tax layer", p.layer === "Production:tax_polygons24" && county.lastUrl.includes("tax_polygons24"))

// The real run
const r = api.refreshRoster()
const b = get("102-island-creek-dr")
t("owner change written", b.owner.stringValue === "New Buyer Llc" && b.verifiedOn.stringValue === today)
t("other fields kept", b.address.stringValue === "102 Island Creek Dr" && b.order.integerValue === "1" && "nullValue" in b.house)
const a = get("100-island-creek-dr")
t("unchanged owner: verifiedOn moves, house kept", a.owner.stringValue === "Smith, Ann B" && a.verifiedOn.stringValue === today && a.house.stringValue === "Sea Breeze")
t("Python-titled owner reads as unchanged", !r.changes.some((c) => c.startsWith("104")))
t("lot missing at county is left alone", r.missing.includes("108 Island Creek Ct") && get("108-island-creek-ct").verifiedOn.stringValue === "2026-12-01")
t("new county lot is reported, not added", r.added.includes("106 Island Creek Ct") && http("get", `${DOCS}/roster/106-island-creek-ct`, { headers: admin }).code === 404)
t("HOA common area and other streets ignored", !r.added.some((x) => /^0 |Weakfish/.test(x)))
t("owner change removes contact info shared on that lot", !hasContact("pat") && !hasContact("sam"))
t("contact info on unchanged lots stays", hasContact("ann"))
t("email names the removed contact info", /Pat Old \(102 Island Creek Dr\)/.test(mail[0].body) && /LLC/.test(mail[0].body))
t("emails the HOA account about the change", mail.length === 1 && mail[0].to === "hoa@example.com" && /1 owner change/.test(mail[0].subject) && /New Buyer Llc/.test(mail[0].body))

// Second run: nothing new, but the missing/added lots still need a look
mail.length = 0
const r2 = api.refreshRoster()
t("no change on second run", r2.changes.length === 0 && mail.length === 1 && /lots need a look/.test(mail[0].subject))

// County moves to a new tax year
county.layers.push("Production:tax_polygons25")
t("follows a newer tax layer", api.previewRosterUpdate().layer === "Production:tax_polygons25")

// County down: no writes, one email
countyDown = true; mail.length = 0
const before = get("100-island-creek-dr").verifiedOn.stringValue
api.refreshRoster()
t("county down: emails, writes nothing", mail.length === 1 && /county lookup failed/.test(mail[0].subject) && get("100-island-creek-dr").verifiedOn.stringValue === before)
countyDown = false

// Without project access (HOA account not Owner/Editor) Firestore refuses it, with a clear message
token = "no-project-access"
let msg = ""
try { api.refreshRoster() } catch (e) { msg = e.message }
t("no project access: clear error", /Owner or Editor/.test(msg))

// The web app can't start it
let routed = ""
try { vm.runInContext("route({ action: 'refreshRoster' })", ctx) } catch (e) { routed = e.code }
t("not reachable through the web app", routed === "bad-request")

console.log(`\n${n - failed}/${n} passed`)
process.exit(failed ? 1 : 0)
