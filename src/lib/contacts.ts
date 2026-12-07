import { useEffect, useState } from "react"
import { collection, doc, getDoc, onSnapshot, setDoc, deleteDoc, writeBatch, serverTimestamp, type Timestamp, type WriteBatch } from "firebase/firestore"
import type { User } from "firebase/auth"
import { db } from "@/lib/firebase"

/**
 * contacts/{uid}: contact info an owner chose to share with other owners in the directory. Optional, and only theirs to
 * write or remove.
 *
 * It belongs to the person (their login), not to the lot or the county's owner name. So it stays when only the form of
 * ownership changes (the county shows "Smith Family LLC" instead of "David Smith" and the board leaves David linked),
 * and it goes when the board unlinks them after a sale: decline() and blockVendor() delete it in the same write, and
 * linkLots() keeps its `lots` equal to the person's linked lots. firestore.rules refuses a members/{uid} change that
 * would leave it behind, so nothing is kept for someone who no longer owns a lot here.
 *
 * Who reads it: board members and confirmed owners. Never the property manager, maintenance, rental companies or
 * vendors.
 */
export type Contact = {
  uid: string
  name: string
  lots: string[]
  phone?: string
  email?: string
  note?: string
  updatedAt?: Timestamp
}
export type ContactInput = { name: string; phone: string; email: string; note: string }

const ref = (uid: string) => doc(db, "contacts", uid)

/** Everyone's shared contact info, for the directory. undefined while loading. */
export function useContacts(enabled: boolean) {
  const [contacts, setContacts] = useState<Contact[] | undefined>(undefined)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!enabled) return
    return onSnapshot(
      collection(db, "contacts"),
      (s) => { setContacts(s.docs.map((d) => ({ ...(d.data({ serverTimestamps: "estimate" }) as Omit<Contact, "uid">), uid: d.id }))); setError(false) },
      () => setError(true),
    )
  }, [enabled])
  return { contacts, error }
}

/** Shares (or updates) the owner's own contact info on their linked lots. Empty fields are left out. */
export function saveContact(user: User, lots: string[], c: ContactInput) {
  const data: Record<string, unknown> = { name: c.name.trim(), lots, updatedAt: serverTimestamp() }
  for (const k of ["phone", "email", "note"] as const) if (c[k].trim()) data[k] = c[k].trim()
  return setDoc(ref(user.uid), data)
}

export const removeContact = (uid: string) => deleteDoc(ref(uid))

/** For the board's member changes: removes the person's shared contact info in the same write. */
export const dropContact = (batch: WriteBatch, uid: string) => batch.delete(ref(uid))

/** For the board's "Change lots": keeps the person's shared contact info on exactly the lots they're linked to. */
export async function followLots(batch: WriteBatch, uid: string, lots: string[]) {
  const s = await getDoc(ref(uid))
  if (s.exists()) batch.update(ref(uid), { lots })
}

export const newBatch = () => writeBatch(db)
