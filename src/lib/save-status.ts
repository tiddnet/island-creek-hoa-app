import { useSyncExternalStore } from "react"

/**
 * Page-level save status for pages that save as soon as something changes.
 * Wrap each write with `tracked`, and show `useSaveStatus()` once on the page (see SaveStatus).
 */
export type SaveState =
  | { status: "inactive" }
  | { status: "active"; description: string }
  | { status: "finished"; description: string }
  | { status: "error"; description: string; retry?: () => void }

let state: SaveState = { status: "inactive" }
let pending = 0
let fadeTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function set(next: SaveState) {
  state = next
  listeners.forEach((l) => l())
}

/** How long a write may take before the page says it hasn't reached the server yet. */
const SLOW_MS = 8000
/** How long "Saved" stays before it fades. */
const SAVED_MS = 4000

/** Why a write failed, in words a board member can act on. */
function reason(e: unknown): string {
  const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : ""
  if (code === "permission-denied") return "Couldn't save. Only board members can change this. Sign in again if you are one."
  if (code === "unavailable" || code === "deadline-exceeded") return "Couldn't save. Check your connection."
  return "Couldn't save. Try again."
}

/** Runs a write and reports Saving, Saved or Couldn't save on the page. */
export function tracked<A extends unknown[]>(write: (...args: A) => Promise<unknown>) {
  return (...args: A): Promise<void> => {
    const run = (): Promise<void> => {
      pending++
      clearTimeout(fadeTimer)
      set({ status: "active", description: "Saving" })
      // Offline, Firestore keeps the write and sends it later, so say so instead of saving forever.
      const slow = setTimeout(() => set({ status: "active", description: "Not saved yet. Waiting for a connection" }), SLOW_MS)
      return write(...args).then(
        () => {
          clearTimeout(slow)
          if (--pending > 0) return
          set({ status: "finished", description: "Saved" })
          fadeTimer = setTimeout(() => set({ status: "inactive" }), SAVED_MS)
        },
        (e) => {
          clearTimeout(slow)
          pending = Math.max(0, pending - 1)
          set({ status: "error", description: reason(e), retry: () => void run() })
        },
      )
    }
    return run()
  }
}

export function useSaveStatus(): SaveState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}
