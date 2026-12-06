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
import { BoardGate } from "@/shared/BoardGate"
import { Select, SelectOption } from "@/components/vita/select"
import { StructuredList } from "@/components/vita/structured-list"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { Tag } from "@/components/vita/tag"
import {
  useSettings, setElectronicProxies, setNextMeeting, setMeetingTime, setMeetingPlace, markCalendarSynced, calendarKey,
  addAgendaItem, removeAgendaItem, PROXY_AMENDMENT, type AgendaItem, type BoardSettings,
} from "@/lib/settings"
import { fromIso, toIso, formatDay } from "@/lib/dates"
import { noticeWindow, earliestMeeting, MEETING_TIMES, timeLabel } from "@/lib/notice"
import { bridgeReady, syncMeetingToCalendar } from "@/lib/bridge"
import type { User } from "firebase/auth"

/** Board only: everyone can read the settings (owners need the meeting and agenda), only the board changes them. */
export function Settings() {
  return (
    <>
      <PageHeader title="Board settings" actions={<SiteNav current="settings" />} />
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

  if (error) return <InlineNotification kind="error" title="Can't reach board settings." subtitle="Check your connection and reload the page." />
  if (!settings) return <InlineLoading description="Loading board settings" />
  const agenda = settings.agenda ?? []

  return (
    <>
      <Stack gap="2xl">
        <Stack gap="md">
          <Heading level={2}>Next owners' meeting</Heading>
          <Text tone="muted">Owners filing a directed proxy choose their vote on each agenda item. Post the agenda before the meeting notice goes out.</Text>
          <div className="max-w-80">
            <DatePicker
              label="Meeting date"
              helperText="At least 10 days away, so notice can go out in time (bylaws 3.5)."
              minDate={earliestMeeting()}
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
          {settings.nextMeeting && (
            <>
              <MeetingDetails settings={settings} />
              <NoticeDeadlines meeting={settings.nextMeeting} />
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
        Bylaws 3.5 need notice 10 to 60 days before an owners' meeting. Email notice counts only for owners who gave an email for notices, and needs 30 days (N.C. G.S. 55A-7-05). Everyone else gets it by mail or by hand.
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
        <StatusIndicator kind="success">On the HOA calendar, with the notice deadlines</StatusIndicator>
      ) : (
        <Text tone="muted">
          {settings.calendar
            ? "The meeting changed since it went on the HOA calendar."
            : "Adds the meeting and its notice deadlines to the HOA's Google Calendar, with email reminders before each deadline."}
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
