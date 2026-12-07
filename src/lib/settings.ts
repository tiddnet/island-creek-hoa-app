import { useEffect, useState } from "react"
import { doc, onSnapshot, setDoc, arrayUnion, arrayRemove, serverTimestamp, deleteField, type Timestamp } from "firebase/firestore"
import type { NoticeMethod, MeetingKind } from "@/lib/notice"
import { db } from "@/lib/firebase"
import { tracked } from "@/lib/save-status"

export type AgendaItem = { id: string; text: string }
export type BoardSettings = {
  /** Off until the owners amend bylaws 3.1.5 (amendment item 1). */
  electronicProxies?: boolean
  /** The next owners' meeting (YYYY-MM-DD) and its agenda, so directed proxies can be filed before it. */
  nextMeeting?: string
  agenda?: AgendaItem[]
  /** Start time ("HH:mm", Eastern) and place of the next owners' meeting, for the notice and the calendar. */
  meetingTime?: string
  meetingPlace?: string
  /** Regular (annual or scheduled), special, or reconvened after a meeting adjourned for lack of quorum (bylaws 3.6). */
  meetingKind?: MeetingKind
  /** For a reconvened meeting: the date of the meeting that adjourned without quorum. */
  adjournedFrom?: string
  /** Notice the board sent outside the app (for a meeting announced before the app had this page). */
  noticeSentOn?: string
  noticeMethod?: NoticeMethod
  /** What was last put on the HOA Google Calendar, so the page can tell when it's out of date. */
  calendar?: { key: string; at: Timestamp; url?: string }
  /**
   * The HOA calendar's secret iCal address, from Google Calendar's settings. Members read it (settings are
   * member-only) to add the calendar to their own calendar app; anyone with it can see the owners' meetings.
   */
  calendarFeed?: string
}

/** A Google Calendar secret iCal address: https://calendar.google.com/calendar/ical/<id>/private-<key>/basic.ics */
export const isCalendarFeed = (url: string) =>
  /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/\s]+\/private-\w+\/basic\.ics$/.test(url.trim())

/**
 * One-click "add" links for Apple Calendar and Outlook. Both subscribe, so owners see changes the board makes.
 * Google Calendar refuses another Google calendar's secret address, so Google users get the calendar shared
 * with them instead (shareCalendar in lib/bridge).
 */
export function calendarAddLinks(feed: string, name = "Island Creek HOA") {
  const webcal = feed.replace(/^https:/, "webcal:")
  return {
    apple: webcal,
    outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(feed)}&name=${encodeURIComponent(name)}`,
    outlookWork: `https://outlook.office.com/calendar/0/addfromweb?url=${encodeURIComponent(feed)}&name=${encodeURIComponent(name)}`,
  }
}

/** Everything the calendar entry shows. When this changes, the calendar needs updating. */
export const calendarKey = (s: BoardSettings) =>
  JSON.stringify([s.nextMeeting ?? "", s.meetingTime ?? "", s.meetingPlace ?? "", (s.agenda ?? []).map((a) => a.text), s.meetingKind ?? "regular"])

const ref = doc(db, "settings", "board")

export function useSettings() {
  const [settings, setSettings] = useState<BoardSettings | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => onSnapshot(ref, (s) => { setSettings((s.data() as BoardSettings) ?? {}); setError(false) }, () => setError(true)), [])
  return { settings, error }
}

export const setElectronicProxies = tracked((on: boolean) => setDoc(ref, { electronicProxies: on }, { merge: true }))
export const setNextMeeting = tracked((iso: string) => setDoc(ref, { nextMeeting: iso, agenda: [] }, { merge: true }))
export const setMeetingTime = tracked((time: string) => setDoc(ref, { meetingTime: time }, { merge: true }))
export const setMeetingPlace = tracked((place: string) => setDoc(ref, { meetingPlace: place }, { merge: true }))
export const setMeetingKind = tracked((kind: MeetingKind) => setDoc(ref, { meetingKind: kind }, { merge: true }))
export const setAdjournedFrom = tracked((iso: string) => setDoc(ref, { adjournedFrom: iso }, { merge: true }))
export const setNoticeSent = tracked((sentOn: string, method: NoticeMethod) => setDoc(ref, { noticeSentOn: sentOn, noticeMethod: method }, { merge: true }))
export const clearNoticeSent = tracked(() => setDoc(ref, { noticeSentOn: deleteField(), noticeMethod: deleteField() }, { merge: true }))
export const markCalendarSynced = (key: string, url: string) => setDoc(ref, { calendar: { key, at: serverTimestamp(), url } }, { merge: true })
export const setCalendarFeed = tracked((url: string) =>
  setDoc(ref, { calendarFeed: url ? url.trim() : deleteField() }, { merge: true }))
export const addAgendaItem = tracked((text: string) =>
  setDoc(ref, { agenda: arrayUnion({ id: "a" + Date.now(), text }) }, { merge: true }))
export const removeAgendaItem = tracked((item: AgendaItem) => setDoc(ref, { agenda: arrayRemove(item) }, { merge: true }))

/** What the bylaws need before electronic proxies can be used. Shown wherever the switch appears. */
export const PROXY_AMENDMENT =
  "Bylaws 3.1.5 says proxies must be written, witnessed and filed with the Secretary. Turn this on only after the owners adopt amendment item 1, which lets an owner sign, file and revoke a proxy in this app and makes directed votes binding. Until then, record paper proxies here."
