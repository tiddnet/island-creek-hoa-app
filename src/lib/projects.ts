import { useEffect, useState } from "react"
import {
  collection, doc, onSnapshot, query, orderBy, addDoc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, deleteField,
  serverTimestamp, writeBatch, Timestamp,
} from "firebase/firestore"
import type { User } from "firebase/auth"
import { db } from "@/lib/firebase"
import type { Meeting } from "@/lib/meeting"
import { formatDay } from "@/lib/dates"

/** In order: what a project goes through. */
export const STATUSES = ["proposed", "approved", "bidding", "in-progress", "done"] as const
export type ProjectStatus = (typeof STATUSES)[number]
export const statusLabel: Record<ProjectStatus, string> = {
  proposed: "Proposed",
  approved: "Approved",
  bidding: "Out for bids",
  "in-progress": "In progress",
  done: "Done",
}
export const statusKind = {
  proposed: "not-started",
  approved: "queued",
  bidding: "in-progress",
  "in-progress": "in-progress",
  done: "success",
} as const

/**
 * A motion in a meeting's roll call that is about this project. "approve" moves a proposed project to Approved
 * when it passes; "award" hires the linked bid's vendor and moves the project to In progress.
 */
export type MotionLink = { date: string; motionId: string; kind: "approve" | "award" | "other"; bidId?: string; created: number }
export type ProjectUpdate = { text: string; at: Timestamp }
export type Award = { bidId: string; company: string; price: number; date: string }
export type Project = {
  id: string
  title: string
  description?: string
  status: ProjectStatus
  budget?: number | null
  lead?: string
  created?: Timestamp
  motions?: Record<string, MotionLink>
  updates?: Record<string, ProjectUpdate>
  awarded?: Award
}
/** The public bid page: only what the board chose to publish. No owner data, no budget. */
export type BidRequest = { title: string; scope: string; area: string; contact: string; closesAt: Timestamp; open: boolean }
export type BidFields = {
  company: string
  contactName: string
  phone: string
  license: string
  insured: boolean
  insurance: string
  price: number
  timeline: string
  quoteUrl: string
  /** Older bids: the one file uploaded. Newer bids use quoteFiles; read both with quoteFilesOf(). */
  quoteFile: QuoteFile | null
  /** Quote files uploaded to the HOA's Google Drive (see src/lib/bridge.ts), for example plaster and tile. */
  quoteFiles: QuoteFile[]
  notes: string
}
export type QuoteFile = { id: string; name: string }
export const quoteFilesOf = (b: { quoteFiles?: QuoteFile[] | null; quoteFile?: QuoteFile | null }): QuoteFile[] =>
  b.quoteFiles?.length ? b.quoteFiles : b.quoteFile ? [b.quoteFile] : []
export type Bid = BidFields & {
  id: string
  email: string
  submittedAt?: Timestamp
  updatedAt?: Timestamp
  /** Set on a bid a board member entered (it came by email or on paper): who entered it, and the day it was received. */
  enteredBy?: string
  receivedOn?: string
  /** A board member who changed a vendor's bid (for example from an emailed revision). */
  updatedBy?: string
}
/** What a board member enters for a bid that came by email or on paper. */
export type RecordedBidFields = Omit<BidFields, "email"> & { email: string; receivedOn: string }

const projectRef = (id: string) => doc(db, "projects", id)
const requestRef = (id: string) => doc(db, "bidRequests", id)
const bidsRef = (id: string) => collection(db, "projects", id, "bids")

/** Lowercase, because Firebase keeps the email as typed and the board list is keyed by lowercase email. */
export const emailKey = (email: string) => email.trim().toLowerCase()

/** True if the login's email has a document in this list (boardMembers or managers). Undefined while checking. */
function useListed(list: "boardMembers" | "managers" | "maintenance" | "pmcs", user: User | null | undefined) {
  const [listed, setListed] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    if (user === undefined) return setListed(undefined)
    if (!user?.email || !user.emailVerified) return setListed(false)
    setListed(undefined)
    getDoc(doc(db, list, emailKey(user.email)))
      .then((s) => setListed(s.exists()))
      .catch(() => setListed(false))
  }, [user, list])
  return listed
}

/** Board members are listed in boardMembers/{email}, set up in the Firebase Console. Undefined while checking. */
export const useIsBoard = (user: User | null | undefined) => useListed("boardMembers", user)
/** The property manager is listed in managers/{email}, added by the board on the Members page. */
export const useIsManager = (user: User | null | undefined) => useListed("managers", user)
/** Maintenance (maintenance/{email}) and rental companies (pmcs/{email}) see only the pool and marina code. */
export const useIsMaintenance = (user: User | null | undefined) => useListed("maintenance", user)
export const useIsRentalCompany = (user: User | null | undefined) => useListed("pmcs", user)

function useLive<T>(subscribe: ((set: (v: T) => void, fail: () => void) => () => void) | null, deps: unknown[]) {
  const [value, setValue] = useState<T | undefined>(undefined)
  const [error, setError] = useState(false)
  useEffect(() => {
    setValue(undefined)
    setError(false)
    if (!subscribe) return
    return subscribe((v) => { setValue(v); setError(false) }, () => setError(true))
  }, deps)
  return { value, error }
}

export function useProjects(enabled: boolean) {
  const { value, error } = useLive<Project[]>(
    enabled
      ? (set, fail) =>
          onSnapshot(
            query(collection(db, "projects"), orderBy("created", "desc")),
            (s) => set(s.docs.map((d) => ({ ...(d.data({ serverTimestamps: "estimate" }) as Omit<Project, "id">), id: d.id }))),
            fail,
          )
      : null,
    [enabled],
  )
  return { projects: value, error }
}

export function useProject(id: string | null) {
  const { value, error } = useLive<Project | null>(
    id
      ? (set, fail) =>
          onSnapshot(
            projectRef(id),
            (s) => set(s.exists() ? { ...(s.data({ serverTimestamps: "estimate" }) as Omit<Project, "id">), id: s.id } : null),
            fail,
          )
      : null,
    [id],
  )
  return { project: value, error }
}

export function useBidRequest(id: string | null) {
  const { value, error } = useLive<BidRequest | null>(
    id ? (set, fail) => onSnapshot(requestRef(id), (s) => set(s.exists() ? (s.data() as BidRequest) : null), fail) : null,
    [id],
  )
  return { request: value, error }
}

/** Board only: the rules refuse everyone else. */
export function useBids(id: string | null) {
  const { value, error } = useLive<Bid[]>(
    id
      ? (set, fail) =>
          onSnapshot(bidsRef(id), (s) => set(s.docs.map((d) => ({ ...(d.data({ serverTimestamps: "estimate" }) as Omit<Bid, "id">), id: d.id }))), fail)
      : null,
    [id],
  )
  return { bids: value, error }
}

/** A vendor's own bid; the bid's id is the vendor's account id, so each vendor has one bid per project. */
export function useMyBid(projectId: string | null, uid: string | null) {
  const { value, error } = useLive<Bid | null>(
    projectId && uid
      ? (set, fail) =>
          onSnapshot(doc(bidsRef(projectId), uid), (s) => set(s.exists() ? ({ ...(s.data() as Omit<Bid, "id">), id: s.id }) : null), fail)
      : null,
    [projectId, uid],
  )
  return { bid: value, error }
}

/** Live roll-call docs for the meeting dates a project links to. */
export function useLinkedMeetings(dates: string[]) {
  const key = [...new Set(dates)].sort().join(",")
  const [meetings, setMeetings] = useState<Record<string, Meeting | null>>({})
  useEffect(() => {
    setMeetings({})
    const unsubs = key
      .split(",")
      .filter(Boolean)
      .map((d) =>
        onSnapshot(
          doc(db, "meetings", d),
          (s) => setMeetings((m) => ({ ...m, [d]: (s.data({ serverTimestamps: "estimate" }) as Meeting) ?? null })),
          () => setMeetings((m) => ({ ...m, [d]: null })),
        ),
      )
    return () => unsubs.forEach((u) => u())
  }, [key])
  return meetings
}

/** Every recorded meeting, newest first, for choosing a motion to link. */
export async function listMeetings() {
  const s = await getDocs(collection(db, "meetings"))
  return s.docs
    .map((d) => ({ date: d.id, meeting: d.data() as Meeting }))
    .filter((m) => /^\d{4}-\d{2}-\d{2}$/.test(m.date))
    .sort((a, b) => b.date.localeCompare(a.date))
}

const newId = (prefix: string) => prefix + Date.now() + Math.random().toString(36).slice(2, 6)

export async function createProject(title: string, description: string) {
  const ref = await addDoc(collection(db, "projects"), {
    title,
    description,
    status: "proposed",
    created: serverTimestamp(),
    updates: { [newId("u")]: { text: "Project proposed.", at: serverTimestamp() } },
  })
  return ref.id
}

type Editable = Partial<Pick<Project, "title" | "description" | "budget" | "lead">>
export const updateProject = (id: string, fields: Editable) => updateDoc(projectRef(id), fields)

export const addUpdate = (id: string, text: string) =>
  updateDoc(projectRef(id), { [`updates.${newId("u")}`]: { text, at: serverTimestamp() } })
export const removeUpdate = (id: string, updateId: string) => updateDoc(projectRef(id), { [`updates.${updateId}`]: deleteField() })

/** Every status change is also logged as an update, so the project's history reads on its own. */
export const setStatus = (id: string, status: ProjectStatus, note?: string) =>
  updateDoc(projectRef(id), {
    status,
    [`updates.${newId("u")}`]: { text: note ?? `Status changed to ${statusLabel[status]}.`, at: serverTimestamp() },
  })

/** Bids close at the end of the chosen day, on the board member's clock; the rules enforce it, not just the page. */
export function closingTime(day: Date) {
  const end = new Date(day)
  end.setHours(23, 59, 59, 0)
  return Timestamp.fromDate(end)
}

export async function openBids(p: Project, req: Omit<BidRequest, "open">) {
  const b = writeBatch(db)
  b.set(requestRef(p.id), { ...req, open: true })
  b.update(projectRef(p.id), {
    status: "bidding",
    [`updates.${newId("u")}`]: { text: `Out for bids until ${req.closesAt.toDate().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.`, at: serverTimestamp() },
  })
  await b.commit()
}
export const updateBidRequest = (id: string, fields: Partial<BidRequest>) => updateDoc(requestRef(id), fields)
export const closeBids = (id: string) =>
  Promise.all([
    updateDoc(requestRef(id), { open: false }),
    updateDoc(projectRef(id), { [`updates.${newId("u")}`]: { text: "Bidding closed.", at: serverTimestamp() } }),
  ])

export const linkMotion = (id: string, link: Omit<MotionLink, "created">) =>
  updateDoc(projectRef(id), { [`motions.${newId("l")}`]: { ...link, created: Date.now() } })
export const unlinkMotion = (id: string, linkId: string) => updateDoc(projectRef(id), { [`motions.${linkId}`]: deleteField() })

export const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 })

/** Puts an award motion on that day's roll call and links it to the project, in one write. */
export async function proposeAward(p: Project, bid: Bid, date: string) {
  const motionId = "m" + Date.now()
  const b = writeBatch(db)
  b.set(
    doc(db, "meetings", date),
    { motions: { [motionId]: { text: `Award ${p.title} to ${bid.company} for ${money(bid.price)}`, created: Date.now(), votes: {} } } },
    { merge: true },
  )
  b.update(projectRef(p.id), { [`motions.${newId("l")}`]: { date, motionId, kind: "award", bidId: bid.id, created: Date.now() } })
  await b.commit()
}

/**
 * Applies a decided motion to the project once: a passed approval moves Proposed to Approved; a passed award records
 * the vendor and moves the project to In progress. Run from the board's view, since the roll call can't write projects.
 */
export async function applyOutcome(p: Project, link: MotionLink, bids: Bid[] | undefined) {
  if (link.kind === "approve" && p.status === "proposed") {
    await setStatus(p.id, "approved", `Approved by motion at the ${formatDay(link.date)} meeting.`)
  }
  if (link.kind === "award" && link.bidId && p.awarded?.bidId !== link.bidId) {
    const bid = bids?.find((b) => b.id === link.bidId)
    if (!bid) return
    await updateDoc(projectRef(p.id), {
      awarded: { bidId: bid.id, company: bid.company, price: bid.price, date: link.date },
      status: "in-progress",
      [`updates.${newId("u")}`]: { text: `Awarded to ${bid.company} for ${money(bid.price)} at the ${formatDay(link.date)} meeting.`, at: serverTimestamp() },
    })
    await updateDoc(requestRef(p.id), { open: false }).catch(() => {})
  }
}

/** Sets the vendor's bid. The first save stamps submittedAt; later saves (before the deadline) stamp updatedAt. */
/** Board only: records a bid that came by email or on paper. Its id starts with "board-" (see firestore.rules). */
export const recordBid = (projectId: string, by: User, fields: RecordedBidFields, existingId?: string) =>
  setDoc(
    doc(bidsRef(projectId), existingId ?? `board-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`),
    { ...fields, enteredBy: by.email, ...(existingId ? { updatedAt: serverTimestamp() } : { submittedAt: serverTimestamp() }) },
    { merge: !!existingId },
  )
/** Board only: changes a vendor's own bid from an emailed revision. Their email and the day they sent it stay. */
export const updateVendorBid = (projectId: string, by: User, bidId: string, fields: Omit<RecordedBidFields, "email" | "receivedOn">) =>
  updateDoc(doc(bidsRef(projectId), bidId), { ...fields, updatedBy: by.email, updatedAt: serverTimestamp() })
export const deleteRecordedBid = (projectId: string, bidId: string) => deleteDoc(doc(bidsRef(projectId), bidId))

export const submitBid = (projectId: string, user: User, fields: BidFields, existing: boolean) =>
  setDoc(
    doc(bidsRef(projectId), user.uid),
    { ...fields, email: user.email, ...(existing ? { updatedAt: serverTimestamp() } : { submittedAt: serverTimestamp() }) },
    { merge: true },
  )

export const bidPageUrl = (id: string) => new URL(`${import.meta.env.BASE_URL}bid.html?p=${encodeURIComponent(id)}`, location.origin).href
