import { useState } from "react"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Toggle } from "@/components/vita/toggle"
import { DatePicker } from "@/components/vita/date-picker"
import { TextInput } from "@/components/vita/text-input"
import { Button } from "@/components/vita/button"
import { Link } from "@/components/vita/link"
import { ContainedList, ContainedListItem } from "@/components/vita/contained-list"
import { InlineNotification } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { ConfirmModal } from "@/components/vita/modal"
import { usePhone } from "@/components/vita/hooks/use-media"
import { Document } from "@/components/vita/icons"
import { SiteNav } from "@/shared/SiteNav"
import { SaveStatus } from "@/shared/SaveStatus"
import { quorumFor, useRoster } from "@/lib/meeting"
import { BoardGate } from "@/shared/BoardGate"
import { Select, SelectOption } from "@/components/vita/select"
import { StructuredList } from "@/components/vita/structured-list"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { Tag } from "@/components/vita/tag"
import {
  useSettings, setElectronicProxies, setNextMeeting, setMeetingTime, setMeetingPlace, markCalendarSynced, calendarKey, setCalendarFeed, isCalendarFeed,
  setNoticeSent, clearNoticeSent, setMeetingKind, setAdjournedFrom,
  addAgendaItem, removeAgendaItem, PROXY_AMENDMENT, type AgendaItem, type BoardSettings,
} from "@/lib/settings"
import { fromIso, toIso, formatDay } from "@/lib/dates"
import {
  noticeWindow, earliestMeeting, MEETING_TIMES, timeLabel, checkSentNotice, noticeMethodLabel, type NoticeMethod,
  meetingKindLabel, daysBetween, RECONVENE_MAX_DAYS, type MeetingKind,
} from "@/lib/notice"
import { Checkbox } from "@/components/vita/checkbox"
import { RadioGroup, RadioButton } from "@/components/vita/radio-button"
import { bridgeReady, syncMeetingToCalendar } from "@/lib/bridge"
import type { User } from "firebase/auth"

/** Board only: everyone can read the settings (owners need the meeting and agenda), only the board changes them. */
export function Settings() {
  return (
    <>
      <PageHeader
        title="Board settings"
        status={<SaveStatus />}
        description="Changes save as soon as you make them."
        actions={<SiteNav current="settings" />}
      />
      <Container className="py-5">
        <BoardGate what="board settings">{(user) => <SettingsBody user={user} />}</BoardGate>
      </Container>
    </>
  )
}

function SettingsBody({ user }: { user: User }) {
  const { settings, error } = useSettings()
  const phone = usePhone()
  const [text, setText] = useState("")
  const [removing, setRemoving] = useState<AgendaItem | null>(null)
  const [pendingDate, setPendingDate] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)

  if (error) return <InlineNotification kind="error" title="Can't reach board settings." subtitle="Check your connection and reload the page." />
  if (!settings) return <InlineLoading description="Loading board settings" />
  const agenda = settings.agenda ?? []
  const noticeSent = recording || !!settings.noticeSentOn
  const kind: MeetingKind = settings.meetingKind ?? "regular"
  const reconvened = kind === "reconvened"

  return (
    <>
      <Stack gap="2xl">
        <Stack gap="md">
          <Heading level={2}>Next owners' meeting</Heading>
          <Text tone="muted">Owners filing a directed proxy choose their vote on each agenda item. Post the agenda before the meeting notice goes out.</Text>
          <MeetingSummary settings={settings} />
          <RadioGroup legend="Kind of meeting" value={kind} onValueChange={(v) => setMeetingKind(v as MeetingKind)}>
            {(Object.keys(meetingKindLabel) as MeetingKind[]).map((k) => (
              <RadioButton
                key={k}
                value={k}
                label={meetingKindLabel[k]}
                helperText={
                  k === "special"
                    ? "Only business named in the notice can be taken up (bylaws 3.4)."
                    : k === "reconvened"
                      ? "Follows a meeting adjourned for lack of quorum. Quorum is 26% (bylaws 3.6)."
                      : undefined
                }
              />
            ))}
          </RadioGroup>
          {reconvened && (
            <div className="max-w-80">
              <DatePicker
                label="Meeting that adjourned without quorum"
                maxDate={new Date()}
                value={settings.adjournedFrom ? fromIso(settings.adjournedFrom) : undefined}
                onValueChange={(d) => d && setAdjournedFrom(toIso(d))}
              />
            </div>
          )}
          <Checkbox
            label="Notice already went out"
            helperText="For a meeting the board announced outside this app. Record when and how, and the date can be sooner than 10 days away."
            checked={noticeSent}
            onCheckedChange={(v) => {
              setRecording(v === true)
              if (v !== true && settings.noticeSentOn) clearNoticeSent()
            }}
          />
          <div className="max-w-80">
            <DatePicker
              label="Meeting date"
              helperText={
                reconvened
                  ? "No minimum notice if this date was announced before the first meeting adjourned."
                  : noticeSent
                    ? "The notice you record below is checked against this date."
                    : "At least 10 days away, so notice can go out in time (bylaws 3.5)."
              }
              minDate={noticeSent || reconvened ? new Date() : earliestMeeting()}
              value={settings.nextMeeting ? fromIso(settings.nextMeeting) : undefined}
              onValueChange={(d) => {
                if (!d) return
                const iso = toIso(d)
                if (iso === settings.nextMeeting) return
                // Changing the date starts a fresh agenda, so ask first when there is one.
                if (agenda.length > 0) setPendingDate(iso)
                else setNextMeeting(iso)
              }}
            />
          </div>
          {noticeSent && <NoticeSent settings={settings} />}
          {settings.nextMeeting && (
            <>
              <MeetingDetails settings={settings} />
              {reconvened ? (
                <ReconvenedNotice settings={settings} />
              ) : settings.noticeSentOn && settings.noticeMethod ? (
                <SentNoticeCheck meeting={settings.nextMeeting} sentOn={settings.noticeSentOn} method={settings.noticeMethod} />
              ) : (
                !noticeSent && <NoticeDeadlines meeting={settings.nextMeeting} />
              )}
              <form
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault()
                  const t = text.trim()
                  if (!t) return
                  addAgendaItem(t)
                  setText("")
                }}
              >
                <TextInput className="w-full sm:flex-1" label="Agenda item" placeholder="Approve 2027 budget" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
                <Button type="submit" variant="secondary" size={phone ? "xl" : "md"} fullWidth={phone} disabled={!text.trim()}>Add agenda item</Button>
              </form>
              {agenda.length === 0 ? (
                <Text tone="muted">No agenda items yet.</Text>
              ) : (
                <ContainedList label="Agenda">
                  {agenda.map((a, i) => (
                    <ContainedListItem
                      key={a.id}
                      icon={Document}
                      action={<Button size="sm" variant="danger-ghost" onClick={() => setRemoving(a)}>Remove</Button>}
                    >
                      {i + 1}. {a.text}
                    </ContainedListItem>
                  ))}
                </ContainedList>
              )}
              {bridgeReady && <CalendarSync settings={settings} user={user} />}
            </>
          )}
        </Stack>

        {bridgeReady && <OwnersCalendar settings={settings} />}

        <Stack gap="md">
          <Heading level={2}>Proxies</Heading>
          <Toggle
            label="Electronic proxies"
            stateText={{ on: "On", off: "Off" }}
            checked={!!settings.electronicProxies}
            onCheckedChange={(v) => setElectronicProxies(v)}
          />
          <InlineNotification
            kind={settings.electronicProxies ? "info" : "warning"}
            title={settings.electronicProxies ? "Owners can file proxies in the app." : "Needs a bylaw amendment first."}
            subtitle={PROXY_AMENDMENT}
          />
        </Stack>

        <Text variant="footnote" tone="muted">Anyone with this page open sees changes within about a second. Owners see the meeting date and agenda on the Proxies page.</Text>
      </Stack>

      <ConfirmModal
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove agenda item?"
        description="Directed proxies already filed keep their vote on it, but it won't be offered to new proxies."
        confirmLabel="Remove agenda item"
        danger
        onConfirm={() => removing && removeAgendaItem(removing)}
      />
      <ConfirmModal
        open={pendingDate !== null}
        onOpenChange={(o) => !o && setPendingDate(null)}
        title="Change the meeting date?"
        description="This clears the agenda. Proxies already filed stay with the date they name."
        confirmLabel="Change date"
        onConfirm={() => pendingDate && setNextMeeting(pendingDate)}
      />
    </>
  )
}

/** The next meeting as it's saved, so the board can see at a glance what owners and the roll call will use. */
function MeetingSummary({ settings }: { settings: BoardSettings }) {
  const { lots } = useRoster()
  const kind: MeetingKind = settings.meetingKind ?? "regular"
  const reconvened = kind === "reconvened"
  const missing = (label: string) => <Tag tone="warning" size="sm">{label}</Tag>
  const notice = () => {
    if (settings.noticeSentOn && settings.noticeMethod)
      return `Sent ${formatDay(settings.noticeSentOn)}, ${noticeMethodLabel[settings.noticeMethod].toLowerCase()}`
    if (reconvened) return "None recorded. Not needed if the date was announced before the first meeting adjourned."
    if (!settings.nextMeeting) return missing("Set a date first")
    const w = noticeWindow(settings.nextMeeting)
    return `Not sent yet. Mail by ${formatDay(w.mailBy)}, email by ${formatDay(w.emailBy)}.`
  }
  const quorum = () => {
    const share = reconvened ? "26%" : "51%"
    return lots ? `${quorumFor(lots.length, reconvened)} of ${lots.length} lots (${share})` : `${share} of lots`
  }
  const calendar = !settings.calendar
    ? "Not added"
    : settings.calendar.key === calendarKey(settings)
      ? "Up to date"
      : "Out of date. Update it below."
  const agenda = settings.agenda?.length ?? 0
  return (
    <StructuredList
      condensed
      flush
      label="Next meeting as saved"
      columns={["Next meeting", "As saved"]}
      rows={[
        { id: "kind", cells: ["Kind", meetingKindLabel[kind]] },
        { id: "date", cells: ["Date", settings.nextMeeting ? formatDay(settings.nextMeeting) : missing("Not set")] },
        { id: "time", cells: ["Start time", settings.meetingTime ? timeLabel(settings.meetingTime) : missing("Not set")] },
        { id: "place", cells: ["Place", settings.meetingPlace || missing("Not set")] },
        { id: "notice", cells: ["Notice", notice()] },
        { id: "quorum", cells: ["Quorum", quorum()] },
        { id: "agenda", cells: ["Agenda", agenda === 1 ? "1 item" : `${agenda} items`] },
        ...(bridgeReady ? [{ id: "calendar", cells: ["HOA calendar", calendar] }] : []),
      ]}
    />
  )
}

/** Time and place. Both save as soon as they change, like the rest of this page. */
function MeetingDetails({ settings }: { settings: BoardSettings }) {
  const [place, setPlace] = useState(settings.meetingPlace ?? "")
  const savePlace = () => {
    const p = place.trim()
    if (p !== (settings.meetingPlace ?? "")) setMeetingPlace(p)
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Select label="Start time" value={settings.meetingTime ?? ""} onValueChange={(t) => setMeetingTime(t)}>
        {MEETING_TIMES.map((t) => (
          <SelectOption key={t} value={t}>{timeLabel(t)}</SelectOption>
        ))}
      </Select>
      <TextInput
        label="Place"
        placeholder="Community dock, or a video call link"
        maxLength={300}
        value={place}
        onChange={(e) => setPlace(e.target.value)}
        onBlur={savePlace}
      />
    </div>
  )
}

/** The notice window for the meeting date, with deadlines already passed marked. */
function NoticeDeadlines({ meeting }: { meeting: string }) {
  const w = noticeWindow(meeting)
  const today = toIso(new Date())
  const passed = (iso: string) => iso < today
  const when = (iso: string, late: string) => (
    <span className="inline-flex flex-wrap items-center gap-2">
      {formatDay(iso)}
      {passed(iso) && <Tag tone="warning" size="sm">{late}</Tag>}
    </span>
  )
  return (
    <Stack gap="sm">
      <Heading level={3}>Meeting notice</Heading>
      <StructuredList
        condensed
        flush
        label="Notice deadlines"
        columns={["Notice", "Date"]}
        rows={[
          { id: "opens", cells: ["Notice can go out from", formatDay(w.opens)] },
          { id: "email", cells: ["Email notice by", when(w.emailBy, "Too late for email")] },
          { id: "mail", cells: ["Mailed or hand-delivered notice by", when(w.mailBy, "Passed")] },
        ]}
      />
      <Text variant="footnote" tone="muted">
        Bylaws 3.5 need notice 10 to 60 days before an owners' meeting. N.C. G.S. 55A-7-05 asks 30 days for notice sent any way other than first-class mail; the app treats email that way to be safe. Email can go only to owners who gave an address for notices; everyone else gets it by mail or by hand.
      </Text>
    </Stack>
  )
}

/** Puts the meeting and its notice deadlines on the HOA Google Calendar, and shows when that's out of date. */
function CalendarSync({ settings, user }: { settings: BoardSettings; user: User }) {
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle")
  const key = calendarKey(settings)
  const current = settings.calendar?.key === key
  const ready = !!settings.meetingTime

  const sync = async () => {
    setState("saving")
    try {
      const r = await syncMeetingToCalendar(
        {
          date: settings.nextMeeting!,
          time: settings.meetingTime!,
          place: settings.meetingPlace ?? "",
          agenda: (settings.agenda ?? []).map((a) => a.text),
          siteUrl: new URL(import.meta.env.BASE_URL, location.origin).href,
          kind: settings.meetingKind ?? "regular",
        },
        user,
      )
      await markCalendarSynced(key, r.calendarUrl)
      setState("idle")
    } catch {
      setState("failed")
    }
  }

  return (
    <Stack gap="sm">
      <Heading level={3}>HOA calendar</Heading>
      {current ? (
        <StatusIndicator kind="success">On the HOA calendar, with the notice deadlines on the board calendar</StatusIndicator>
      ) : (
        <Text tone="muted">
          {settings.calendar
            ? "The meeting changed since it went on the HOA calendar."
            : "Adds the meeting to the HOA's Google Calendar, which owners can add to their own calendar. The notice deadlines go on a separate board calendar, with email reminders before each."}
        </Text>
      )}
      {state === "failed" && (
        <InlineNotification kind="error" title="The calendar wasn't updated." subtitle="Check your connection and try again." />
      )}
      {!current && (
        <div>
          <Button variant="secondary" disabled={!ready} loading={state === "saving"} onClick={() => void sync()}>
            {settings.calendar ? "Update HOA calendar" : "Add to HOA calendar"}
          </Button>
        </div>
      )}
      {!ready && <Text variant="footnote" tone="muted">Choose a start time first.</Text>}
      {settings.calendar?.url && (
        <Link href={settings.calendar.url} external>Open the HOA calendar</Link>
      )}
    </Stack>
  )
}

/**
 * The HOA calendar's secret iCal address. Once it's here, members get "Add to my calendar" on the Directory.
 * Settings are member-only, so the address never reaches anyone who isn't logged in and approved.
 */
function OwnersCalendar({ settings }: { settings: BoardSettings }) {
  const [feed, setFeed] = useState(settings.calendarFeed ?? "")
  const value = feed.trim()
  const invalid = value !== "" && !isCalendarFeed(value)
  const save = () => {
    if (!invalid && value !== (settings.calendarFeed ?? "")) setCalendarFeed(value)
  }
  return (
    <Stack gap="md">
      <Heading level={2}>Owners' calendar</Heading>
      <Text tone="muted">
        Owners add the HOA calendar to Google Calendar, Apple Calendar or Outlook from the Directory. They see owners' meetings
        only, and the calendar updates when you change the meeting here.
      </Text>
      <TextInput
        label="Secret address in iCal format"
        placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
        helperText="In Google Calendar, signed in as the HOA account: Settings, Island Creek HOA, Integrate calendar. Copy the secret address in iCal format."
        invalid={invalid}
        invalidText="Paste the secret address. It starts with https://calendar.google.com/calendar/ical/ and ends with basic.ics."
        value={feed}
        onChange={(e) => setFeed(e.target.value)}
        onBlur={save}
      />
      {settings.calendarFeed ? (
        <StatusIndicator kind="success">Owners can add the calendar</StatusIndicator>
      ) : (
        <StatusIndicator kind="undefined">Owners can't add the calendar yet</StatusIndicator>
      )}
      <Text variant="footnote" tone="muted">
        Anyone with the address can see the owners' meetings. If it gets out, reset it in Google Calendar (the same place) and
        paste the new one here. Owners who added the old one add the calendar again.
      </Text>
    </Stack>
  )
}

/** When and how the board sent notice outside the app. Both save as soon as they're set. */
function NoticeSent({ settings }: { settings: BoardSettings }) {
  const [method, setMethod] = useState<NoticeMethod>(settings.noticeMethod ?? "mail")
  const save = (sentOn: string | undefined, m: NoticeMethod) => {
    if (sentOn) setNoticeSent(sentOn, m)
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="max-w-80">
        <DatePicker
          label="Notice sent on"
          maxDate={new Date()}
          value={settings.noticeSentOn ? fromIso(settings.noticeSentOn) : undefined}
          onValueChange={(d) => d && save(toIso(d), method)}
        />
      </div>
      <RadioGroup
        legend="How it went out"
        value={method}
        onValueChange={(v) => {
          setMethod(v as NoticeMethod)
          save(settings.noticeSentOn, v as NoticeMethod)
        }}
      >
        {(Object.keys(noticeMethodLabel) as NoticeMethod[]).map((m) => (
          <RadioButton key={m} value={m} label={noticeMethodLabel[m]} />
        ))}
      </RadioGroup>
    </div>
  )
}

/** The recorded notice, checked against the meeting date. A record, so it warns rather than blocks. */
function SentNoticeCheck({ meeting, sentOn, method }: { meeting: string; sentOn: string; method: NoticeMethod }) {
  const check = checkSentNotice(meeting, sentOn, method)
  return (
    <Stack gap="sm">
      <Heading level={3}>Meeting notice</Heading>
      <InlineNotification
        kind={check.ok ? "success" : "warning"}
        title={`Sent ${formatDay(sentOn)}, ${noticeMethodLabel[method].toLowerCase()}`}
        subtitle={check.message}
      />
    </Stack>
  )
}

/** A reconvened meeting: notice rules from G.S. 55A-7-05(d) and 55A-7-07(e), and the lower quorum from bylaws 3.6. */
function ReconvenedNotice({ settings }: { settings: BoardSettings }) {
  const gap = settings.adjournedFrom && settings.nextMeeting ? daysBetween(settings.adjournedFrom, settings.nextMeeting) : null
  const tooLate = gap !== null && gap > RECONVENE_MAX_DAYS
  return (
    <Stack gap="sm">
      <Heading level={3}>Meeting notice</Heading>
      {tooLate ? (
        <InlineNotification
          kind="warning"
          title={`${gap} days after the meeting that adjourned`}
          subtitle="More than 120 days after the original date, the board must set a new record date (G.S. 55A-7-07(e)), and full notice then goes to every owner, 10 to 60 days ahead."
        />
      ) : (
        <Text>
          No new notice is needed if the new date, time and place were announced at the meeting before it adjourned (G.S. 55A-7-05(d)). Bylaws 3.6 sets no notice period of its own. If they weren't announced, send notice to every owner.
        </Text>
      )}
      {settings.noticeSentOn && settings.noticeMethod && settings.nextMeeting && (
        <InlineNotification
          kind="success"
          title={`Sent ${formatDay(settings.noticeSentOn)}, ${noticeMethodLabel[settings.noticeMethod].toLowerCase()}`}
          subtitle={checkSentNotice(settings.nextMeeting, settings.noticeSentOn, settings.noticeMethod, true).message}
        />
      )}
      <Text variant="footnote" tone="muted">Quorum at this meeting is 26% of lots (bylaws 3.6). The roll call uses it on the meeting day.</Text>
    </Stack>
  )
}
