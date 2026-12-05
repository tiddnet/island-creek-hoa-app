import { useEffect, useState } from "react"
import { doc, onSnapshot, setDoc, arrayUnion, arrayRemove } from "firebase/firestore"
import { db } from "@/lib/firebase"

export type AgendaItem = { id: string; text: string }
export type BoardSettings = {
  /** Off until the owners amend bylaws 3.1.5 (amendment item 1). */
  electronicProxies?: boolean
  /** The next owners' meeting (YYYY-MM-DD) and its agenda, so directed proxies can be filed before it. */
  nextMeeting?: string
  agenda?: AgendaItem[]
}

const ref = doc(db, "settings", "board")

export function useSettings() {
  const [settings, setSettings] = useState<BoardSettings | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => onSnapshot(ref, (s) => { setSettings((s.data() as BoardSettings) ?? {}); setError(false) }, () => setError(true)), [])
  return { settings, error }
}

export const setElectronicProxies = (on: boolean) => setDoc(ref, { electronicProxies: on }, { merge: true })
export const setNextMeeting = (iso: string) => setDoc(ref, { nextMeeting: iso, agenda: [] }, { merge: true })
export const addAgendaItem = (text: string) =>
  setDoc(ref, { agenda: arrayUnion({ id: "a" + Date.now(), text }) }, { merge: true })
export const removeAgendaItem = (item: AgendaItem) => setDoc(ref, { agenda: arrayRemove(item) }, { merge: true })

/** What the bylaws need before electronic proxies can be used. Shown wherever the switch appears. */
export const PROXY_AMENDMENT =
  "Bylaws 3.1.5 says proxies must be written, witnessed and filed with the Secretary. Turn this on only after the owners adopt amendment item 1, which lets an owner sign, file and revoke a proxy in this app and makes directed votes binding. Until then, record paper proxies here."
