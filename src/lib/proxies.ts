import { useEffect, useState } from "react"
import { collection, doc, onSnapshot, query, where, runTransaction, updateDoc, serverTimestamp, type Timestamp } from "firebase/firestore"
import { db } from "@/lib/firebase"
import type { Vote } from "@/lib/meeting"

/**
 * Proxies for owners' meetings.
 *
 * What the law and the bylaws require, and how this meets it:
 * - Dated, or the proxy is void (G.S. 47F-3-110(b)): `signedAt` is the server's time.
 * - Valid only for the meeting named in it (bylaws 3.1.5): one `meeting` date per proxy.
 * - Holder is another owner, the Secretary, or a non-resident owner's lessee, attorney or
 *   management agent (3.1.5): `holder.kind`.
 * - Filed with the Secretary before the meeting starts (3.1.5): a proxy signed after call to
 *   order doesn't count.
 * - Revoked only by notice to the presiding officer (3.1.5, 47F-3-110(b)): `revoked`.
 * - One vote per lot (3.1.1): the document id is meeting + lot, so a lot has one proxy.
 * - Filed with the Secretary (3.1.5): only an owner the board linked to the lot on the Members page
 *   can sign one electronically (a login proves an email address, not ownership), so it's filed as
 *   it's signed. Older ones count once the Secretary confirms the signer.
 * - Owners more than 30 days behind on assessments can't vote (3.1.6): the rules refuse a proxy for
 *   a lot the board marked past due.
 * - Electronic signing needs the owner's consent to do business electronically (G.S. 66-315)
 *   and counts only once bylaws 3.1.5 is amended (board setting `electronicProxies`).
 */
export type HolderKind = "owner" | "secretary" | "agent"
export type Proxy = {
  meeting: string
  lot: string
  ownerName: string
  holder: { kind: HolderKind; name: string; lot?: string }
  type: "general" | "directed"
  /** Agenda item id -> the owner's vote. Items left out are the holder's choice. */
  directions?: Record<string, Vote>
  method: "electronic" | "paper"
  /** Paper proxies: who witnessed the owner's signature. */
  witness?: string
  /** Paper proxies: the date written on the proxy (YYYY-MM-DD). */
  datedOn?: string
  consent?: boolean
  signerEmail?: string
  signerUid?: string
  signedAt: Timestamp
  revoked?: { at: Timestamp; by: string }
  /** Electronic proxies: the Secretary has checked that the person who signed owns the lot. */
  confirmed?: { at: Timestamp; by: string }
  /** Electronic proxies: signed by an owner the board linked to this lot on the Members page (checked by the rules). */
  ownerLinked?: boolean
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
export const proxyId = (meeting: string, lot: string) => `${meeting}_${slug(lot)}`

export function useProxies(meeting: string | undefined) {
  const [proxies, setProxies] = useState<(Proxy & { id: string })[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!meeting) { setProxies([]); return }
    return onSnapshot(
      query(collection(db, "proxies"), where("meeting", "==", meeting)),
      (s) => { setProxies(s.docs.map((d) => ({ id: d.id, ...(d.data({ serverTimestamps: "estimate" }) as Proxy) }))); setError(false) },
      () => setError(true),
    )
  }, [meeting])
  return { proxies, error }
}

export class ProxyExists extends Error {}

/** Files a proxy. Fails with ProxyExists if this lot already has one for the meeting that isn't revoked. */
export async function fileProxy(p: Omit<Proxy, "signedAt" | "revoked">) {
  const ref = doc(db, "proxies", proxyId(p.meeting, p.lot))
  await runTransaction(db, async (tx) => {
    const existing = await tx.get(ref)
    if (existing.exists() && !existing.data().revoked) throw new ProxyExists()
    // Firestore rejects undefined fields.
    const clean = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined))
    tx.set(ref, { ...clean, signedAt: serverTimestamp() })
  })
}

export const confirmProxy = (id: string) =>
  updateDoc(doc(db, "proxies", id), { confirmed: { at: serverTimestamp(), by: "Secretary" } })

export const revokeProxy = (id: string, by: string) =>
  updateDoc(doc(db, "proxies", id), { revoked: { at: serverTimestamp(), by } })

/**
 * Whether a proxy counts at this meeting: not revoked, filed before call to order, and, if signed
 * electronically, confirmed by the Secretary and only while the board has electronic proxies on.
 */
export function proxyCounts(p: Proxy, calledToOrderMs: number | undefined, electronicOn: boolean) {
  if (p.revoked) return false
  if (p.method === "electronic" && (!electronicOn || !(p.confirmed || p.ownerLinked))) return false
  if (calledToOrderMs !== undefined && p.signedAt.toMillis() > calledToOrderMs) return false
  return true
}

export const holderLabel = (p: Proxy) =>
  p.holder.kind === "secretary" ? "the Secretary" : p.holder.kind === "owner" ? `${p.holder.name} (${p.holder.lot})` : p.holder.name
