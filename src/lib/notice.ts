import { fromIso, toIso } from "@/lib/dates"

/**
 * Notice rules for an owners' meeting:
 *   - Bylaws 3.5: notice 10 to 60 days before an annual, regular or special meeting.
 *   - G.S. 55A-7-05(c)(1): 10 days by first-class, registered or certified mail; 30 days if sent any other way.
 *     Email goes only to owners who designated an address (55A-1-41(c), 55A-1-70(b)). The statute doesn't say
 *     whether email counts as "other than first class", so the app plays safe and asks 30 days for email.
 *   - Reconvened meeting (bylaws 3.6, after one adjourned for lack of quorum): no new notice is needed if the new
 *     date, time and place were announced before the first meeting adjourned (55A-7-05(d)); bylaws 3.6 sets no
 *     notice period of its own. More than 120 days after the original date needs a new record date, and then full
 *     notice (55A-7-07(e)).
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

export type MeetingKind = "regular" | "special" | "reconvened"
export const meetingKindLabel: Record<MeetingKind, string> = {
  regular: "Annual or regular",
  special: "Special",
  reconvened: "Reconvened after no quorum",
}
export const RECONVENE_MAX_DAYS = 120

/** How notice of a meeting went out, when the board sent it outside the app. */
export type NoticeMethod = "mail" | "email" | "both"
export const noticeMethodLabel: Record<NoticeMethod, string> = {
  mail: "By mail or by hand",
  email: "By email only",
  both: "By mail or by hand, and by email",
}

/** Whole days from one local date to another. */
export const daysBetween = (from: string, to: string) => Math.round((fromIso(to).getTime() - fromIso(from).getTime()) / 86_400_000)

export type NoticeCheck = { days: number; ok: boolean; message: string }

/** Checks notice already sent against bylaws 3.5 (10 to 60 days) and G.S. 55A-7-05 (30 days by email). */
export function checkSentNotice(meeting: string, sentOn: string, method: NoticeMethod, reconvened = false): NoticeCheck {
  const days = daysBetween(sentOn, meeting)
  const d = `${days} day${days === 1 ? "" : "s"}`
  if (reconvened) {
    return { days, ok: true, message: `Notice went out ${d} before the meeting. A reconvened meeting needs no minimum notice when its date was announced before the first meeting adjourned (G.S. 55A-7-05(d)), so this is on record as extra notice.` }
  }
  if (days > NOTICE.earliestDays) {
    return { days, ok: false, message: `Notice went out ${d} before the meeting. Bylaws 3.5 allow at most 60 days, so send it again closer to the date.` }
  }
  if (days < NOTICE.mailDays) {
    return { days, ok: false, message: `Notice went out ${d} before the meeting. Bylaws 3.5 need at least 10 days, so move the meeting or send notice again.` }
  }
  if (method === "email" && days < NOTICE.emailDays) {
    return {
      days,
      ok: false,
      message: `Email notice went out ${d} before the meeting. Notice sent any way other than first-class mail needs 30 days (G.S. 55A-7-05(c)(1)), and the app treats email that way to be safe, so owners who got it only by email may not have been properly notified. Mail or hand-deliver it to them now if there are still 10 days left, or move the meeting.`,
    }
  }
  if (method === "both" && days < NOTICE.emailDays) {
    return { days, ok: true, message: `Notice went out ${d} before the meeting. The mailed or hand-delivered notice meets bylaws 3.5; the email copy was a courtesy.` }
  }
  return { days, ok: true, message: `Notice went out ${d} before the meeting, within what bylaws 3.5${method === "mail" ? "" : " and G.S. 55A-7-05"} require.` }
}
