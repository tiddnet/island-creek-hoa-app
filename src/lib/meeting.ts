import { useEffect, useState } from "react"
import {
  collection, getDocs, query, orderBy, doc, setDoc, updateDoc, deleteField, onSnapshot, serverTimestamp,
  type Timestamp,
} from "firebase/firestore"
import { db } from "@/lib/firebase"

export type Lot = { address: string; owner: string; house: string | null; order: number; verifiedOn?: string }
export type Vote = "yes" | "no" | "abstain"
export type Outcome = "passed" | "failed"
/** The tally frozen when the vote is closed, so later roll-call changes can't alter a decided motion. */
/** `recordedBy`: a board member entered the result afterwards (a vote taken before the app, or on paper). */
export type MotionResult = { outcome: Outcome; yes: number; no: number; abstain: number; at: Timestamp; recordedBy?: string }
export type Motion = {
  text: string
  created: number
  votes?: Record<string, Vote>
  movedBy?: string
  secondedBy?: string
  result?: MotionResult
}
/** Lots present and quorum at the moment the meeting was called to order. */
export type CallToOrder = { at: Timestamp; present: number; quorum: number; byProxy?: number }
/** Arrivals and departures between call to order and adjournment, for the minutes. */
export type Arrival = { lot: string; present: boolean; at: Timestamp }
export type Meeting = {
  checked?: Record<string, boolean>
  quorum?: number
  motions?: Record<string, Motion>
  notes?: string
  calledToOrder?: CallToOrder
  adjourned?: { at: Timestamp }
  arrivals?: Record<string, Arrival>
}

/**
 * Bylaws 3.6: quorum is lots entitled to cast at least 51% of the total votes (one vote per lot, 3.1.1).
 * If a meeting is adjourned for lack of quorum, the rescheduled meeting needs only 26%.
 */
export const quorumFor = (lots: number, rescheduled = false) => Math.ceil(lots * (rescheduled ? 0.26 : 0.51))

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
    () =>
      onSnapshot(
        doc(db, "meetings", iso),
        // Times come from Firestore's clock, so every device agrees. Until the server confirms a write,
        // "estimate" fills in the local time instead of null, so a just-pressed Call to order shows a time at once.
        (snap) => { setMeeting((snap.data({ serverTimestamps: "estimate" }) as Meeting) ?? {}); setError(false) },
        () => setError(true),
      ),
    [iso],
  )
  return { meeting, error }
}

const ref = (iso: string) => doc(db, "meetings", iso)
const eventId = () => "e" + Date.now() + Math.random().toString(36).slice(2, 6)
/** While the meeting is in progress, each change is also logged with its time for the minutes. */
export const setPresent = (iso: string, address: string, present: boolean, inProgress = false) =>
  setDoc(
    ref(iso),
    {
      checked: { [address]: present },
      ...(inProgress && { arrivals: { [eventId()]: { lot: address, present, at: serverTimestamp() } } }),
    },
    { merge: true },
  )
export const callToOrder = (iso: string, present: number, quorum: number, byProxy = 0) =>
  setDoc(ref(iso), { calledToOrder: { at: serverTimestamp(), present, quorum, byProxy } }, { merge: true })
export const undoCallToOrder = (iso: string) => updateDoc(ref(iso), { calledToOrder: deleteField(), arrivals: deleteField() })
export const adjourn = (iso: string) => setDoc(ref(iso), { adjourned: { at: serverTimestamp() } }, { merge: true })
export const reopenMeeting = (iso: string) => updateDoc(ref(iso), { adjourned: deleteField() })
export const setMotionPerson = (iso: string, id: string, field: "movedBy" | "secondedBy", address: string) =>
  updateDoc(ref(iso), { [`motions.${id}.${field}`]: address })
/** Passed means more yes than no among the lots that voted; abstentions don't count either way. */
export const closeVote = (iso: string, id: string, yes: number, no: number, abstain: number) =>
  updateDoc(ref(iso), {
    [`motions.${id}.result`]: { outcome: yes > no ? "passed" : "failed", yes, no, abstain, at: serverTimestamp() },
  })
/** A vote already taken (at a past meeting, or on paper): the board enters the counts afterwards. Same rule as closeVote. */
export const recordResult = (iso: string, id: string, yes: number, no: number, abstain: number, by: string) =>
  updateDoc(ref(iso), {
    [`motions.${id}.result`]: { outcome: yes > no ? "passed" : "failed", yes, no, abstain, at: serverTimestamp(), recordedBy: by },
  })
export const reopenVote = (iso: string, id: string) => updateDoc(ref(iso), { [`motions.${id}.result`]: deleteField() })
export const setQuorum = (iso: string, quorum: number) => setDoc(ref(iso), { quorum }, { merge: true })
export const clearPresent = (iso: string) => setDoc(ref(iso), { checked: {} }, { merge: true })
export const saveNotes = (iso: string, notes: string) => setDoc(ref(iso), { notes }, { merge: true })
/** `id` is the agenda item's id when the motion comes from the posted agenda, so directed proxies apply to it. */
export const addMotion = (iso: string, text: string, id = "m" + Date.now()) =>
  setDoc(ref(iso), { motions: { [id]: { text, created: Date.now(), votes: {} } } }, { merge: true })
export const removeMotion = (iso: string, id: string) => updateDoc(ref(iso), { [`motions.${id}`]: deleteField() })
/** Choosing the active choice again clears the vote. */
export const castVote = (iso: string, id: string, address: string, choice: Vote, current?: Vote) =>
  updateDoc(ref(iso), { [`motions.${id}.votes.${address}`]: current === choice ? deleteField() : choice })

/** Oldest verifiedOn across all lots, or null if any lot has none. */
export function verifiedDate(lots: Lot[]): string | null {
  if (lots.length === 0 || lots.some((l) => !l.verifiedOn)) return null
  return lots.map((l) => l.verifiedOn as string).sort()[0]
}
