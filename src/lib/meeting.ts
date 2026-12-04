import { useEffect, useState } from "react"
import {
  collection, getDocs, query, orderBy, doc, setDoc, updateDoc, deleteField, onSnapshot,
} from "firebase/firestore"
import { db } from "@/lib/firebase"

export type Lot = { address: string; owner: string; house: string | null; order: number; verifiedOn?: string }
export type Vote = "yes" | "no" | "abstain"
export type Motion = { text: string; created: number; votes?: Record<string, Vote> }
export type Meeting = {
  checked?: Record<string, boolean>
  quorum?: number
  motions?: Record<string, Motion>
  notes?: string
}

export const DEFAULT_QUORUM = 9

/** Meeting date comes from the device clock; each calendar day is its own shared sheet. */
export function today() {
  let now = new Date()
  // Dev builds only: ?date=YYYY-MM-DD points the page at a throwaway meeting doc so writes can be tested
  // without touching a real meeting day. Production builds ignore it.
  if (import.meta.env.DEV) {
    const d = new URLSearchParams(location.search).get("date")
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) now = new Date(`${d}T12:00:00`)
  }
  return {
    iso: now.toLocaleDateString("en-CA"),
    display: now.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" }),
  }
}

export function useRoster() {
  const [lots, setLots] = useState<Lot[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    getDocs(query(collection(db, "roster"), orderBy("order")))
      .then((snap) => setLots(snap.docs.map((d) => d.data() as Lot)))
      .catch(() => setError(true))
  }, [])
  return { lots, error }
}

/** Live listener on meetings/{date}; `meeting` is null until the first snapshot arrives. */
export function useMeeting(iso: string) {
  const [meeting, setMeeting] = useState<Meeting | null>(null)
  const [error, setError] = useState(false)
  useEffect(
    () => onSnapshot(doc(db, "meetings", iso), (snap) => { setMeeting((snap.data() as Meeting) ?? {}); setError(false) }, () => setError(true)),
    [iso],
  )
  return { meeting, error }
}

const ref = (iso: string) => doc(db, "meetings", iso)
export const setPresent = (iso: string, address: string, present: boolean) =>
  setDoc(ref(iso), { checked: { [address]: present } }, { merge: true })
export const setQuorum = (iso: string, quorum: number) => setDoc(ref(iso), { quorum }, { merge: true })
export const clearPresent = (iso: string) => setDoc(ref(iso), { checked: {} }, { merge: true })
export const saveNotes = (iso: string, notes: string) => setDoc(ref(iso), { notes }, { merge: true })
export const addMotion = (iso: string, text: string) =>
  setDoc(ref(iso), { motions: { ["m" + Date.now()]: { text, created: Date.now(), votes: {} } } }, { merge: true })
export const removeMotion = (iso: string, id: string) => updateDoc(ref(iso), { [`motions.${id}`]: deleteField() })
/** Choosing the active choice again clears the vote. */
export const castVote = (iso: string, id: string, address: string, choice: Vote, current?: Vote) =>
  updateDoc(ref(iso), { [`motions.${id}.votes.${address}`]: current === choice ? deleteField() : choice })

/** Oldest verifiedOn across all lots, or null if any lot has none. */
export function verifiedDate(lots: Lot[]): string | null {
  if (lots.length === 0 || lots.some((l) => !l.verifiedOn)) return null
  return lots.map((l) => l.verifiedOn as string).sort()[0]
}
