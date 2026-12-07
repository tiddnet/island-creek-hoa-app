import { useCallback, useEffect, useState } from "react"
import type { User } from "firebase/auth"

/**
 * The HOA Google account bridge: an Apps Script web app (apps-script/) that runs as the HOA account and
 * reaches its Drive. Paste the web app URL here after deploying it (apps-script/README.md). Like the
 * Firebase config, the URL is public by design: the script checks every caller's login itself.
 */
export const BRIDGE_URL: string = "https://script.google.com/macros/s/AKfycbxGY655OqyCRIZmegqj0UHys6fzx6wCP-yrrrlcRLtcy5MIqFazCwE54430TSAyzwOyJA/exec"
export const bridgeReady = BRIDGE_URL !== ""

export const MAX_PDF_MB = 10
/** What the bridge accepts (apps-script/Code.gs FILE_TYPES): PDF, Word, Excel and photos. For a file picker's accept. */
export const UPLOAD_ACCEPT = ".pdf,.docx,.doc,.xlsx,.xls,.jpg,.jpeg,.png"
export const UPLOAD_KINDS = "PDF, Word, Excel, JPG or PNG"

export class BridgeError extends Error {
  constructor(public code: string, message: string) {
    super(message)
  }
}

/** Calls the bridge. Sends JSON as text/plain, which Apps Script accepts without a CORS preflight. */
export async function callBridge<T>(action: string, params: Record<string, unknown>, user?: User | null): Promise<T> {
  if (!bridgeReady) throw new BridgeError("not-set-up", "The HOA Google account isn't connected yet.")
  const idToken = user ? await user.getIdToken() : undefined
  const res = await fetch(BRIDGE_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, idToken, ...params }),
  })
  if (!res.ok) throw new BridgeError("failed", `The bridge answered ${res.status}`)
  const body = (await res.json()) as { ok: boolean; result?: T; error?: string; message?: string }
  if (!body.ok) throw new BridgeError(body.error ?? "failed", body.message ?? "Something went wrong")
  return body.result as T
}

export type FolderKey = "governing" | "minutes" | "quotes" | "projects"
export type LibraryFile = { id: string; name: string; mimeType: string; size: number; updated: string; group: string; url: string }

/** Lists one library folder. Board-only folders need a signed-in board member. */
export function useLibrary(folder: FolderKey, user: User | null | undefined, allowed: boolean) {
  const [files, setFiles] = useState<LibraryFile[] | undefined>(undefined)
  const [error, setError] = useState<BridgeError | null>(null)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  useEffect(() => {
    if (!allowed || !bridgeReady) return
    let live = true
    setError(null)
    callBridge<{ files: LibraryFile[] }>("list", { folder }, user)
      .then((r) => live && setFiles(r.files.sort((a, b) => b.updated.localeCompare(a.updated))))
      .catch((e) => live && setError(e instanceof BridgeError ? e : new BridgeError("failed", String(e))))
    return () => {
      live = false
    }
  }, [folder, user, allowed, tick])
  return { files, error, reload }
}

/** Reads a file as base64 without the data: prefix. */
export function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

/** Checks a picked file before sending it. Returns the problem in words, or null. */
export function pdfProblem(file: File): string | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? ""
  if (!UPLOAD_ACCEPT.split(",").includes(`.${ext}`)) return `This kind of file can't be uploaded. Use a ${UPLOAD_KINDS} file.`
  if (file.size > MAX_PDF_MB * 1024 * 1024) return `This file is larger than ${MAX_PDF_MB} MB. Make it smaller and try again.`
  return null
}

/** Board only: uploads a PDF to a library folder. */
export async function uploadToLibrary(folder: FolderKey, file: File, user: User) {
  return callBridge<{ id: string; name: string }>("upload", { folder, name: file.name, data: await toBase64(file) }, user)
}

/** A vendor's written quote, saved to the HOA's Drive in the project's folder. */
export async function uploadBidQuote(projectId: string, company: string, file: File, user: User) {
  return callBridge<{ id: string; name: string }>("uploadBidQuote", { projectId, company, name: file.name, data: await toBase64(file) }, user)
}

/**
 * Board only: opens a file kept in the HOA's Drive. The tab opens first, while the click still counts,
 * so pop-up blockers allow it; the file arrives through the bridge.
 */
export async function openLibraryFile(fileId: string, user: User) {
  const tab = window.open("", "_blank")
  try {
    const f = await callBridge<{ name: string; mimeType: string; data: string }>("download", { fileId }, user)
    const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes], { type: f.mimeType }))
    // PDFs and photos open in the tab; Word and Excel files download, to open in Word, Excel or Google Docs.
    const viewable = f.mimeType === "application/pdf" || f.mimeType.startsWith("image/")
    if (tab && viewable) tab.location.href = url
    else {
      tab?.close()
      const a = document.createElement("a")
      a.href = url
      a.download = f.name
      a.click()
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    tab?.close()
    throw e
  }
}

/** What the bridge puts on the HOA calendar for the next owners' meeting. */
export type MeetingForCalendar = { date: string; time: string; place: string; agenda: string[]; siteUrl: string; kind: string }

/**
 * Board only: puts the next owners' meeting on the HOA Google Calendar with its notice deadlines,
 * replacing whatever the bridge put there for the previous date.
 */
/** Members: shares the HOA calendar with the caller's login email, for Google Calendar, and returns its add link. */
export const shareCalendar = (user: User) => callBridge<{ calendarUrl: string; email: string }>("shareCalendar", {}, user)

export const syncMeetingToCalendar = (meeting: MeetingForCalendar, user: User) =>
  callBridge<{ calendarUrl: string }>("syncNextMeeting", meeting, user)
