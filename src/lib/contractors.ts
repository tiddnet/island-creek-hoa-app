import { useCallback, useEffect, useState } from "react"
import type { User } from "firebase/auth"
import { callBridge, BridgeError } from "@/lib/bridge"

/**
 * The contractors who look after Island Creek, with their phone numbers. They live in the "Contractor contacts"
 * Google Sheet in the HOA account's Drive (apps-script/Code.gs), never in this repository: it's public.
 * Members, maintenance and rental companies read the list; board members and the property manager change it.
 */
export type Contractor = {
  id: string
  category: string
  company: string
  contact: string
  phone: string
  email: string
  notes: string
  updatedBy: string
  updated: string
}
export type ContractorDraft = Omit<Contractor, "id" | "updatedBy" | "updated"> & { id?: string }

/** What the community needs someone for, in the order the page lists them. */
export const CATEGORIES = [
  "Septic company",
  "Landscaping",
  "Well pump and irrigation",
  "Pool",
  "Marina",
  "Ramps",
  "Road repair",
  "Bridge inspection",
] as const

/** Sheet order within a category; categories in CATEGORIES order, then any others added in Google Sheets. */
export function byCategory(list: Contractor[]) {
  const known = CATEGORIES as readonly string[]
  const others = [...new Set(list.map((c) => c.category).filter((c) => !known.includes(c)))].sort()
  return [...known, ...others].map((category) => ({ category, contractors: list.filter((c) => c.category === category) }))
}

/** A phone number as a tel: link, keeping only what a dialer reads. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^0-9+*#,;]/g, "")}`

export function useContractors(user: User | null | undefined) {
  const [contractors, setContractors] = useState<Contractor[] | undefined>(undefined)
  const [error, setError] = useState<BridgeError | null>(null)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  useEffect(() => {
    if (!user) return
    let live = true
    setError(null)
    callBridge<{ contractors: Contractor[] }>("contractors", {}, user)
      .then((r) => live && setContractors(r.contractors))
      .catch((e) => live && setError(e instanceof BridgeError ? e : new BridgeError("failed", String(e))))
    return () => {
      live = false
    }
  }, [user, tick])
  return { contractors, error, reload }
}

/** Board and property manager: adds a contractor, or changes one when it has an id. */
export const saveContractor = (contractor: ContractorDraft, user: User) =>
  callBridge<Contractor>("saveContractor", { contractor }, user)

/** Board and property manager: removes a contractor from the sheet. */
export const removeContractor = (id: string, user: User) => callBridge<{ id: string }>("removeContractor", { id }, user)
