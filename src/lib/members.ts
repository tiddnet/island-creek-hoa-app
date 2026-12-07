import { useEffect, useState } from "react"
import {
  collection, collectionGroup, doc, onSnapshot, setDoc, updateDoc, deleteDoc, serverTimestamp, type Timestamp,
} from "firebase/firestore"
import type { User } from "firebase/auth"
import { db } from "@/lib/firebase"
import { emailKey } from "@/lib/projects"
import { newBatch, dropContact, followLots } from "@/lib/contacts"

/**
 * Members: who can do what, managed by the board on the Members page (see firestore.rules).
 *
 * - members/{uid}: one per login. An owner asks to be linked to their lot (`lotsClaimed`); the board
 *   approves and links the lot(s) (`lots`), or declines. A vendor the board blocks gets one too.
 *   Linking replaces "Confirm owner" on every electronic proxy: a linked owner's proxy is filed with
 *   the Secretary as it's signed.
 * - boardMembers/{email}: the board. The first one is added in the Firebase Console.
 * - managers/{email}: the property manager, added by the board.
 * - maintenance/{email}, pmcs/{email}: maintenance and rental companies, who see only the pool and marina code.
 * - lotStanding/{address}: assessments more than 30 days past due, so the lot can't vote (bylaws 3.1.6).
 *
 * One vote per lot (bylaws 3.1.1): several logins can be linked to one lot (co-owners), but the lot
 * still has one proxy and one vote, and co-owners name one voter (Declaration, Article 5, Section 2).
 */
export type MemberStatus = "approved" | "declined" | "blocked"
export type Member = {
  id: string
  email: string
  name: string
  note?: string
  lotsClaimed?: string[]
  requestedAt?: Timestamp
  kind?: "vendor"
  status?: MemberStatus
  lots?: string[]
  decidedBy?: string
  decidedAt?: Timestamp
}
export type BoardMember = { email: string; name?: string; addedBy?: string; addedAt?: Timestamp }
export type Standing = { pastDue: boolean; updatedBy?: string; updatedAt?: Timestamp }
export type Vendor = { uid: string; email: string; company: string; contactName: string; phone?: string; insured: boolean; projects: string[] }

/**
 * "denied" means the rules refused the read. For a board member that means the published Firestore rules are
 * older than the app (members, lotStanding and the bids list are new in firestore.rules).
 */
export type LoadError = false | "denied" | "failed"

function useLive<T>(subscribe: ((set: (v: T) => void, fail: (e?: { code?: string }) => void) => () => void) | null, deps: unknown[]) {
  const [value, setValue] = useState<T | undefined>(undefined)
  const [error, setError] = useState<LoadError>(false)
  useEffect(() => {
    setValue(undefined)
    setError(false)
    if (!subscribe) return
    return subscribe((v) => { setValue(v); setError(false) }, (e) => setError(e?.code === "permission-denied" ? "denied" : "failed"))
  }, deps)
  return { value, error }
}

/** The logged-in person's own record: null if they haven't asked yet, undefined while loading. */
export function useMyMember(user: User | null | undefined) {
  const uid = user?.uid
  const { value, error } = useLive<Member | null>(
    uid ? (set, fail) => onSnapshot(doc(db, "members", uid), (s) => set(s.exists() ? ({ ...(s.data() as Omit<Member, "id">), id: s.id }) : null), fail) : null,
    [uid],
  )
  return { member: user === null ? null : value, error }
}

/** An owner asks to be linked to their lot(s). */
export const requestAccess = (user: User, name: string, lotsClaimed: string[], note: string) =>
  setDoc(doc(db, "members", user.uid), { email: user.email, name, note, lotsClaimed, requestedAt: serverTimestamp() })

export const updateRequest = (uid: string, name: string, lotsClaimed: string[], note: string) =>
  updateDoc(doc(db, "members", uid), { name, note, lotsClaimed })

/** Board only. */
export function useMembers() {
  const { value, error } = useLive<Member[]>(
    (set, fail) => onSnapshot(collection(db, "members"), (s) => set(s.docs.map((d) => ({ ...(d.data({ serverTimestamps: "estimate" }) as Omit<Member, "id">), id: d.id }))), fail),
    [],
  )
  return { members: value, error }
}

const decision = (by: User, status: MemberStatus, lots: string[]) => ({ status, lots, decidedBy: by.email, decidedAt: serverTimestamp() })

/**
 * Approve as the owner of these lots, or change which lots a member is linked to. Contact info they shared moves with
 * their lots (contacts.ts), so it keeps showing while they still own a lot here.
 */
export async function linkLots(by: User, uid: string, lots: string[]) {
  const batch = newBatch()
  batch.update(doc(db, "members", uid), decision(by, "approved", lots))
  await followLots(batch, uid, lots)
  return batch.commit()
}

/** Declines a request, or unlinks an owner who sold. Any contact info they shared is deleted in the same write. */
export function decline(by: User, uid: string) {
  const batch = newBatch()
  batch.update(doc(db, "members", uid), decision(by, "declined", []))
  dropContact(batch, uid)
  return batch.commit()
}

/** Blocks a vendor from sending or changing bids. Works whether or not they have a member record. */
export function blockVendor(by: User, v: Vendor, existing: Member | undefined) {
  if (!existing) return setDoc(doc(db, "members", v.uid), { email: v.email, name: v.company, kind: "vendor", ...decision(by, "blocked", []) })
  const batch = newBatch()
  batch.update(doc(db, "members", v.uid), decision(by, "blocked", []))
  dropContact(batch, v.uid)
  return batch.commit()
}
/** Unblocking a vendor removes the record the block made; a member who asked for access goes back to pending review. */
export const unblock = (m: Member) => (m.kind === "vendor" ? deleteDoc(doc(db, "members", m.id)) : updateDoc(doc(db, "members", m.id), { status: "declined" }))

const usePeople = (list: "boardMembers" | "managers" | "maintenance" | "pmcs") =>
  useLive<BoardMember[]>(
    (set, fail) => onSnapshot(collection(db, list), (s) => set(s.docs.map((d) => ({ ...(d.data({ serverTimestamps: "estimate" }) as Omit<BoardMember, "email">), email: d.id })).sort((a, b) => a.email.localeCompare(b.email))), fail),
    [list],
  )

/** Board only. */
export function useBoardMembers() {
  const { value, error } = usePeople("boardMembers")
  return { board: value, error }
}

export const addBoardMember = (by: User, email: string, name: string) =>
  setDoc(doc(db, "boardMembers", emailKey(email)), { name, addedBy: by.email, addedAt: serverTimestamp() })
export const removeBoardMember = (email: string) => deleteDoc(doc(db, "boardMembers", email))

/**
 * managers/{email}: the property manager. She sees and makes projects, records bids, marks lot standing and uses the
 * board's library folders, but doesn't vote, approve owners, change board settings or propose awards. The board adds her.
 */
export function useManagers() {
  const { value, error } = usePeople("managers")
  return { managers: value, error }
}

export const addManager = (by: User, email: string, name: string) =>
  setDoc(doc(db, "managers", emailKey(email)), { name, addedBy: by.email, addedAt: serverTimestamp() })
export const removeManager = (email: string) => deleteDoc(doc(db, "managers", email))

/** maintenance/{email}: can log in, change the pool and marina code and record when it's set at the gates. */
export function useMaintenance() {
  const { value, error } = usePeople("maintenance")
  return { maintenance: value, error }
}
export const addMaintenance = (by: User, email: string, name: string) =>
  setDoc(doc(db, "maintenance", emailKey(email)), { name, addedBy: by.email, addedAt: serverTimestamp() })
export const removeMaintenance = (email: string) => deleteDoc(doc(db, "maintenance", email))

/** pmcs/{email}: a rental company (manages short-term rentals of owners' houses). Sees the current and upcoming codes only. */
export function useRentalCompanies() {
  const { value, error } = usePeople("pmcs")
  return { rentalCompanies: value, error }
}
export const addRentalCompany = (by: User, email: string, name: string) =>
  setDoc(doc(db, "pmcs", emailKey(email)), { name, addedBy: by.email, addedAt: serverTimestamp() })
export const removeRentalCompany = (email: string) => deleteDoc(doc(db, "pmcs", email))

/** Board: every lot's standing. Owners can read only their own lots'. */
export function useStanding(enabled: boolean) {
  const { value, error } = useLive<Record<string, Standing>>(
    enabled ? (set, fail) => onSnapshot(collection(db, "lotStanding"), (s) => set(Object.fromEntries(s.docs.map((d) => [d.id, d.data() as Standing]))), fail) : null,
    [enabled],
  )
  return { standing: value, error }
}

export function useLotStanding(lot: string | undefined) {
  const { value } = useLive<Standing | null>(
    lot ? (set, fail) => onSnapshot(doc(db, "lotStanding", lot), (s) => set(s.exists() ? (s.data() as Standing) : null), fail) : null,
    [lot],
  )
  return value
}

export const setPastDue = (by: User, lot: string, pastDue: boolean) =>
  setDoc(doc(db, "lotStanding", lot), { pastDue, updatedBy: by.email, updatedAt: serverTimestamp() })

/** Board only: every vendor who has sent a bid, from all projects' bids at once. */
export function useVendors(titles: Record<string, string>) {
  const { value, error } = useLive<Vendor[]>(
    (set, fail) =>
      onSnapshot(collectionGroup(db, "bids"), (s) => {
        const byUid = new Map<string, Vendor>()
        for (const d of s.docs) {
          const b = d.data()
          // A bid the board entered has no vendor login behind it, so there's nobody to list or block.
          if (b.enteredBy) continue
          const projectId = d.ref.parent.parent?.id ?? ""
          const v = byUid.get(d.id) ?? { uid: d.id, email: b.email, company: b.company, contactName: b.contactName, phone: b.phone, insured: !!b.insured, projects: [] as string[] }
          v.projects.push(projectId)
          byUid.set(d.id, v)
        }
        set([...byUid.values()].sort((a, b) => a.company.localeCompare(b.company)))
      }, fail),
    [],
  )
  return { vendors: value?.map((v) => ({ ...v, projects: v.projects.map((p) => titles[p] ?? p) })), error }
}

/**
 * Last seen: stamps visits/{email} when someone opens a member page, at most once per browser session so it stays
 * well inside the free tier. Best effort: a failure here never gets in the way.
 */
export function stampVisit(user: User) {
  const key = `visit:${user.uid}`
  if (!user.email || sessionStorage.getItem(key)) return
  sessionStorage.setItem(key, "1")
  setDoc(doc(db, "visits", emailKey(user.email)), { lastSeen: serverTimestamp() }).catch(() => sessionStorage.removeItem(key))
}

export type Visit = { email: string; lastSeen?: Timestamp }

/** Board only: everyone's last visit, most recent first. */
export function useVisits() {
  const { value, error } = useLive<Visit[]>(
    (set, fail) =>
      onSnapshot(
        collection(db, "visits"),
        (s) => set(s.docs.map((d) => ({ email: d.id, lastSeen: d.get("lastSeen", { serverTimestamps: "estimate" }) as Timestamp | undefined })).sort((a, b) => (b.lastSeen?.toMillis() ?? 0) - (a.lastSeen?.toMillis() ?? 0))),
        fail,
      ),
    [],
  )
  return { visits: value, error }
}
