import { fromIso, toIso } from "@/lib/dates"

/**
 * Notice rules for an owners' meeting:
 *   - Bylaws 3.5: written notice 10 to 60 days before the meeting.
 *   - G.S. 55A-7-05 and 55A-1-70: notice by email only to owners who gave an email for notices, at least
 *     30 days ahead. Mailed or hand-delivered notice keeps the bylaws' 10 days.
 */
export const NOTICE = { earliestDays: 60, emailDays: 30, mailDays: 10 } as const

const minus = (iso: string, days: number) => {
  const d = fromIso(iso)
  d.setDate(d.getDate() - days)
  return toIso(d)
}

export type NoticeWindow = { opens: string; emailBy: string; mailBy: string }

export const noticeWindow = (meeting: string): NoticeWindow => ({
  opens: minus(meeting, NOTICE.earliestDays),
  emailBy: minus(meeting, NOTICE.emailDays),
  mailBy: minus(meeting, NOTICE.mailDays),
})

/** The earliest meeting date that still allows mailed notice from today. */
export const earliestMeeting = (today = new Date()) => {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  d.setDate(d.getDate() + NOTICE.mailDays)
  return d
}

/** Half-hour steps from 8 AM to 8:30 PM, as "HH:mm". */
export const MEETING_TIMES = Array.from({ length: 26 }, (_, i) => {
  const mins = 8 * 60 + i * 30
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`
})

export const timeLabel = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
}
