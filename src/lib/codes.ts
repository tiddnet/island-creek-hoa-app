import { useEffect, useState } from "react"
import { collection, doc, onSnapshot, query, where, orderBy, limit, writeBatch, updateDoc, serverTimestamp, type Timestamp } from "firebase/firestore"
import type { User } from "firebase/auth"
import { db } from "@/lib/firebase"
import { callBridge, bridgeReady, BRIDGE_URL } from "@/lib/bridge"
import { toIso } from "@/lib/dates"

/**
 * The pool and marina code: one code for both gates, changed on a monthly rotation (see firestore.rules).
 *
 * - poolCodes/{YYYY-MM-DD}: the code from that day (also kept as `startsOn`) until the next one starts. Usually the 1st of a month, but
 *   maintenance can change it any day. `setAt`/`setBy` say when someone actually reset the keypads to it.
 *   A removed code keeps its record with `removed: true`, so the log always matches.
 * - codeLog/{auto}: every change, written in the same batch as the change itself (the rules check that), and
 *   never edited or removed. Board, property manager and maintenance read it.
 *
 * Owners and rental companies read the schedule; Spencer's Cove members read the codes that start on or before the date
 * their dues are paid through. The codes themselves never go in this repository: it's public.
 */
export type PoolCode = {
  id: string
  code: string
  startsOn?: string
  note?: string
  removed?: boolean
  updatedBy: string
  updatedAt?: Timestamp
  setBy?: string
  setAt?: Timestamp
}
export type LogAction = "added" | "changed" | "removed" | "set"
/** `via: "assistant"`: made by the person's AI assistant with their key (apps-script/Code.gs, assistant API), not on this page. */
export type LogEntry = { id: string; action: LogAction; startsOn: string; code: string; by: string; via?: "assistant"; at?: Timestamp }

/**
 * The codes that are in use or planned: removed ones are left out. Oldest first. `through` limits them to codes that start
 * on or before that date (a Spencer's Cove member's dues). For someone who keeps the code (`keeper`), codes saved before
 * `startsOn` existed get it added, so Spencer's Cove members can see them.
 */
export function usePoolCodes({ through, keeper = false }: { through?: string; keeper?: boolean } = {}) {
  const [codes, setCodes] = useState<PoolCode[] | undefined>(undefined)
  const [error, setError] = useState<false | "denied" | "failed">(false)
  useEffect(
    () =>
      onSnapshot(
        through ? query(collection(db, "poolCodes"), where("startsOn", "<=", through)) : collection(db, "poolCodes"),
        (s) => {
          setError(false)
          if (keeper) for (const d of s.docs) if (!d.get("startsOn")) void updateDoc(d.ref, { startsOn: d.id }).catch(() => {})
          setCodes(
            s.docs
              .map((d) => ({ ...(d.data({ serverTimestamps: "estimate" }) as Omit<PoolCode, "id">), id: d.id }))
              .filter((c) => !c.removed)
              .sort((a, b) => a.id.localeCompare(b.id)),
          )
        },
        (e) => setError(e.code === "permission-denied" ? "denied" : "failed"),
      ),
    [through, keeper],
  )
  return { codes, error }
}

/** The last 200 changes, newest first. Board, property manager and maintenance only. */
export function useCodeLog(enabled: boolean) {
  const [log, setLog] = useState<LogEntry[] | undefined>(undefined)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!enabled) return
    return onSnapshot(
      query(collection(db, "codeLog"), orderBy("at", "desc"), limit(200)),
      (s) => { setError(false); setLog(s.docs.map((d) => ({ ...(d.data({ serverTimestamps: "estimate" }) as Omit<LogEntry, "id">), id: d.id }))) },
      () => setError(true),
    )
  }, [enabled])
  return { log, error }
}

/** The code in effect today, and the ones after it. */
export function splitSchedule(codes: PoolCode[], today = toIso(new Date())) {
  const started = codes.filter((c) => c.id <= today)
  return { current: started[started.length - 1], past: started.slice(0, -1).reverse(), upcoming: codes.filter((c) => c.id > today) }
}

/** The code the keypads were last reset to, if anyone recorded it. */
export const lastSet = (codes: PoolCode[]) =>
  codes.filter((c) => c.setAt).sort((a, b) => (b.setAt!.toMillis() - a.setAt!.toMillis()))[0]

export const isCode = (s: string) => /^[0-9A-Za-z#*]{1,20}$/.test(s)

type Change = { startsOn: string; code: string; note?: string; action: Exclude<LogAction, "set">; setNow?: boolean }

/** Writes code changes and their log entries in one batch, so the log can't miss a change. */
export async function saveCodes(by: User, changes: Change[], existing: PoolCode[]) {
  const batch = writeBatch(db)
  for (const c of changes) {
    const log = doc(collection(db, "codeLog"))
    const prev = existing.find((e) => e.id === c.startsOn)
    const kept = prev && prev.code === c.code && !prev.removed
    batch.set(log, { action: c.action, startsOn: c.startsOn, code: c.code, by: by.email, at: serverTimestamp() })
    batch.set(doc(db, "poolCodes", c.startsOn), {
      code: c.code,
      startsOn: c.startsOn,
      note: c.note ?? prev?.note ?? "",
      removed: c.action === "removed",
      updatedBy: by.email,
      updatedAt: serverTimestamp(),
      logId: log.id,
      // A new code hasn't been put on the keypads yet, unless maintenance is setting it now.
      ...(c.setNow ? { setBy: by.email, setAt: serverTimestamp() } : kept && prev.setAt ? { setBy: prev.setBy, setAt: prev.setAt } : {}),
    })
    if (c.setNow) {
      const setLog = doc(collection(db, "codeLog"))
      batch.set(setLog, { action: "set", startsOn: c.startsOn, code: c.code, by: by.email, at: serverTimestamp() })
    }
  }
  await batch.commit()
}

/** Maintenance reset the keypads to this code. */
export async function markSet(by: User, c: PoolCode) {
  const batch = writeBatch(db)
  const log = doc(collection(db, "codeLog"))
  batch.set(log, { action: "set", startsOn: c.id, code: c.code, by: by.email, at: serverTimestamp() })
  batch.update(doc(db, "poolCodes", c.id), { startsOn: c.id, setBy: by.email, setAt: serverTimestamp(), logId: log.id, updatedBy: by.email, updatedAt: serverTimestamp() })
  await batch.commit()
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
export type Parsed = { line: string; startsOn?: string; code?: string }

/**
 * Reads a pasted list, one code per line: "May: 1234", "June 15 5678", "June 1, 2027: 5678", "2027-07-01 9012" or "7/1/2027 9012".
 * The bridge reads emailed codes the same way (apps-script/Code.gs, codeDay).
 * A month without a year means its next 1st from today (this month counts if it's today's month).
 */
export function parseList(text: string, today = new Date()): Parsed[] {
  return text
    .split("\n")
    .map((l) => l.replace(/^[\s*•-]+/, "").trim())
    .filter(Boolean)
    .map((line) => {
      const code = line.match(/([0-9A-Za-z#*]{1,20})\s*$/)?.[1]
      const head = code ? line.slice(0, line.length - code.length).replace(/[:=\s-]+$/, "").trim() : line
      let startsOn: string | undefined
      const iso = head.match(/^(\d{4})-(\d{2})-(\d{2})$/)
      const us = head.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
      const month = head.match(/^([A-Za-z]{3,9})\.?(?:\s+(\d{1,2})(?:st|nd|rd|th)?)?(?:,?\s+(\d{4}))?$/)
      if (iso) startsOn = head
      else if (us) startsOn = toIso(new Date(+us[3], +us[1] - 1, +us[2]))
      else if (month) {
        const m = MONTHS.indexOf(month[1].slice(0, 3).toLowerCase())
        if (m >= 0) {
          const year = month[3] ? +month[3] : m >= today.getMonth() ? today.getFullYear() : today.getFullYear() + 1
          const day = month[2] ? +month[2] : 1
          const d = new Date(year, m, day)
          if (d.getMonth() === m) startsOn = toIso(d)
        }
      }
      return { line, startsOn, code: startsOn && code && isCode(code) && !/^[A-Za-z]+$/.test(code) ? code : undefined }
    })
}

/** How the code emails to owners, rental companies and Spencer's Cove members are going. */
export type CodeMail = { on: boolean; noticeDays: number; lastAt: string; lastCount: number; waiting: number }

/** Keepers only. `undefined` while loading, `null` if the bridge doesn't have it yet (an older deployment). */
export function useCodeMail(user: User | undefined, enabled: boolean) {
  const [mail, setMail] = useState<CodeMail | null | undefined>(undefined)
  useEffect(() => {
    if (!enabled || !user || !bridgeReady) return
    let live = true
    callBridge<CodeMail>("codeMail", {}, user).then((m) => live && setMail(m)).catch(() => live && setMail(null))
    return () => { live = false }
  }, [user, enabled])
  return mail
}

/**
 * Assistant keys: a keeper's AI assistant uses one to read and change the codes through the bridge (MCP or plain HTTP).
 * The key is shown once, when it's made; the bridge keeps only its hash.
 */
export type AssistantKey = { id: string; label: string; created: string; lastUsed: string; expires: string }

/** `undefined` while loading, `null` if the bridge doesn't have keys yet (an older deployment). */
export function useAssistantKeys(user: User | undefined, enabled: boolean) {
  const [keys, setKeys] = useState<AssistantKey[] | null | undefined>(undefined)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!enabled || !user || !bridgeReady) return
    let live = true
    callBridge<{ keys: AssistantKey[] }>("assistantKeys", {}, user).then((r) => live && setKeys(r.keys)).catch(() => live && setKeys(null))
    return () => { live = false }
  }, [user, enabled, tick])
  return { keys, reload: () => setTick((t) => t + 1) }
}

export const createAssistantKey = (user: User, label: string) =>
  callBridge<{ key: string; item: AssistantKey }>("createAssistantKey", { label }, user)
export const revokeAssistantKey = (user: User, id: string) => callBridge<{ id: string }>("revokeAssistantKey", { id }, user)

/** The MCP connector link for a key: the bridge URL with the key in it (Apps Script can't read headers). */
export const connectorUrl = (key: string) => `${BRIDGE_URL}?key=${key}`
