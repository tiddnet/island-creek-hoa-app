import { useEffect, useRef, useState } from "react"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Kpi, KpiGroup } from "@/components/vita/kpi"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { ContainedList, ContainedListItem } from "@/components/vita/contained-list"
import { Toggle } from "@/components/vita/toggle"
import { NumberInput } from "@/components/vita/number-input"
import { TextInput, TextArea } from "@/components/vita/text-input"
import { Button, ButtonSet } from "@/components/vita/button"
import { Tile } from "@/components/vita/tile"
import { HelperText } from "@/components/vita/helper-text"
import { InlineNotification, toast } from "@/components/vita/notification"
import { Dropdown } from "@/components/vita/dropdown"
import { Timeline, type TimelineEvent } from "@/components/vita/timeline"
import { ConfirmModal } from "@/components/vita/modal"
import { InlineLoading } from "@/components/vita/loading"
import { SiteNav } from "@/shared/SiteNav"
import { Home, Time, Copy } from "@/components/vita/icons"
import { usePhone } from "@/components/vita/hooks/use-media"
import {
  quorumFor, today, useRoster, useMeeting, verifiedDate, setPresent, setQuorum, clearPresent,
  saveNotes, addMotion, removeMotion, castVote, callToOrder, undoCallToOrder, adjourn, reopenMeeting,
  setMotionPerson, closeVote, reopenVote, type Lot, type Meeting, type Motion, type Vote,
} from "@/lib/meeting"
import type { Timestamp } from "firebase/firestore"
import { useSettings, type AgendaItem } from "@/lib/settings"
import { useProxies, proxyCounts, holderLabel, type Proxy } from "@/lib/proxies"
import { useAccess } from "@/shared/SiteGate"
import { useStanding } from "@/lib/members"

const { iso, display } = today()

const time = (t: Timestamp | number) =>
  new Date(typeof t === "number" ? t : t.toMillis()).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
const ms = (t: Timestamp | number) => (typeof t === "number" ? t : t.toMillis())

function formatDay(d: string) {
  const [y, m, day] = d.split("-").map(Number)
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}

export function RollCall() {
  const { lots, error: rosterError } = useRoster()
  const { meeting, error: meetingError } = useMeeting(iso)
  // Settings and proxies are extras: if they can't load (for example, before the new Firestore rules
  // are published), the roll call still works without them.
  const { settings, error: settingsError } = useSettings()
  const { proxies, error: proxyError } = useProxies(iso)
  // Lot standing is private to the board and the property manager, so only their roll call knows which lots
  // can't vote (bylaws 3.1.6). Everyone else's works as before.
  const access = useAccess()
  const { standing } = useStanding(!!access?.staff)
  // The property manager follows along but doesn't vote or record (firestore.rules: meetings writes are board or owner).
  const viewOnly = !!access && !access.board && !access.owner
  const [confirmClear, setConfirmClear] = useState(false)
  // On a phone the "Present" label crowds out the address, which is what people scan for; the switch shows the state.
  const phone = usePhone()

  if (rosterError || meetingError) {
    return (
      <Container className="py-5">
        <InlineNotification kind="error" title="Can't reach the roll call." subtitle="Check your connection and reload the page." />
      </Container>
    )
  }
  if (!lots || !meeting || (!settings && !settingsError) || (!proxies && !proxyError)) {
    return (
      <Container className="py-5">
        <InlineLoading description="Loading lots" />
      </Container>
    )
  }

  const checked = meeting.checked ?? {}
  // Bylaws 3.6: a meeting reconvened after one adjourned for lack of quorum needs 26%, set on Board settings.
  const reconvened = settings?.nextMeeting === iso && settings?.meetingKind === "reconvened"
  const quorum = meeting.quorum ?? quorumFor(lots.length, reconvened)
  const electronicOn = !!settings?.electronicProxies
  const proxyByLot: Record<string, Proxy> = Object.fromEntries(
    (proxies ?? []).filter((p) => proxyCounts(p, meeting.calledToOrder?.at.toMillis(), electronicOn)).map((p) => [p.lot, p]),
  )
  // A lot is present in person, or by a proxy filed before call to order (bylaws 3.6: "in person or by proxy").
  const present = lots.filter((l) => checked[l.address] || proxyByLot[l.address])
  const byProxy = present.filter((l) => !checked[l.address]).length
  const agenda = settings?.nextMeeting === iso ? settings.agenda ?? [] : []
  const short = quorum - present.length
  const met = short <= 0
  const verified = verifiedDate(lots)
  const inProgress = !!meeting.calledToOrder && !meeting.adjourned

  return (
    <>
      <PageHeader
        title="Roll call"
        description={display}
        actions={<SiteNav current="roll-call" />}
        status={
          <StatusIndicator kind={met ? "success" : "warning"}>
            {met ? "Quorum met" : `Quorum not met (${short} short)`}
          </StatusIndicator>
        }
        kpis={
          <KpiGroup bare>
            <Kpi label="Lots present" value={present.length} helperText={`of ${lots.length}`} />
          </KpiGroup>
        }
      />
      {/* Stays on screen while scrolling the lots, so quorum is never out of sight. */}
      <div className="sticky top-0 z-10 border-b border-border-subtle bg-background py-2 no-print">
        <Container>
          <Inline justify="between" wrap>
            <Text variant="headline">{present.length} of {lots.length} lots present</Text>
            <StatusIndicator kind={met ? "success" : "warning"} size="sm">
              {met ? "Quorum met" : `Quorum not met (${short} short)`}
            </StatusIndicator>
          </Inline>
        </Container>
      </div>
      <Container className="py-5">
        <Stack gap="xl">
          {viewOnly && (
            <InlineNotification
              kind="info"
              title="View only"
              subtitle="Board members and owners record attendance and votes. As property manager, you can follow along."
            />
          )}
          <MeetingControl meeting={meeting} present={present.length} byProxy={byProxy} quorum={quorum} met={met} />
          <Stack gap="sm">
            <div className="max-w-56">
              <NumberInput
                label="Quorum needs"
                unit="lots"
                min={1}
                max={lots.length}
                value={quorum}
                onValueChange={(v) => v && setQuorum(iso, v)}
              />
            </div>
            <HelperText>
              {`Bylaws: 51% of lots (${quorumFor(lots.length)} of ${lots.length}). At a meeting rescheduled for lack of quorum, 26% (${quorumFor(lots.length, true)} of ${lots.length}). Lots voting by proxy count as present.`}
            </HelperText>
          </Stack>
          <HelperText>
            {verified
              ? `Lot list verified against Dare County records on ${formatDay(verified)}.`
              : "Lot list verification date not recorded."}
          </HelperText>

          <ContainedList label="Lots">
            {lots.map((lot) => (
              <ContainedListItem
                key={lot.address}
                icon={Home}
                tone={checked[lot.address] || proxyByLot[lot.address] ? "success" : "neutral"}
                subtitle={[
                  lot.owner,
                  lot.house,
                  proxyByLot[lot.address] && `${proxyByLot[lot.address].type === "directed" ? "Directed proxy" : "Proxy"} held by ${holderLabel(proxyByLot[lot.address])}`,
                ].filter(Boolean).join(" · ")}
                action={
                  <Toggle
                    hideLabel
                    label={`${lot.address} present`}
                    stateText={phone ? undefined : { on: "Present", off: proxyByLot[lot.address] ? "By proxy" : "Not present" }}
                    checked={!!checked[lot.address]}
                    onCheckedChange={(v) => setPresent(iso, lot.address, v, inProgress)}
                  />
                }
              >
                {lot.address}
              </ContainedListItem>
            ))}
          </ContainedList>

          <Motions meeting={meeting} present={present} proxyByLot={proxyByLot} agenda={agenda} pastDue={(a) => !!standing?.[a]?.pastDue} />
          <Notes meeting={meeting} />
          {meeting.calledToOrder && <Minutes meeting={meeting} lots={lots} />}

          <ButtonSet className="no-print">
            {meeting.calledToOrder && (
              <Button
                variant="secondary"
                icon={Copy}
                feedback={{ success: "Minutes copied", error: "Couldn't copy" }}
                onAction={() => navigator.clipboard.writeText(minutesText(meeting, lots))}
              >
                Copy minutes
              </Button>
            )}
            <Button variant="secondary" onClick={() => window.print()}>Print or save as PDF</Button>
            <Button variant="danger-ghost" onClick={() => setConfirmClear(true)}>Clear all present</Button>
          </ButtonSet>
          <Text variant="footnote" tone="muted">
            Each calendar day has its own shared roll call. Anyone with this page open sees changes within about a second.
          </Text>
        </Stack>
      </Container>

      <ConfirmModal
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear all present?"
        description="This marks every lot as not present, for everyone with this page open."
        confirmLabel="Clear all present"
        danger
        onConfirm={() => clearPresent(iso)}
      />
    </>
  )
}

function Motions({ meeting, present: inRoom, proxyByLot, agenda, pastDue }: { meeting: Meeting; present: Lot[]; proxyByLot: Record<string, Proxy>; agenda: AgendaItem[]; pastDue: (address: string) => boolean }) {
  // Present lots that can vote; a lot more than 30 days behind on assessments can't (bylaws 3.1.6).
  const present = inRoom.filter((l) => !pastDue(l.address))
  const barred = inRoom.filter((l) => pastDue(l.address))
  const phone = usePhone()
  const [text, setText] = useState("")
  const [removing, setRemoving] = useState<string | null>(null)
  const motions = motionsInOrder(meeting)
  const notYetMoved = agenda.filter((a) => !meeting.motions?.[a.id])

  return (
    <Stack gap="md">
      <Heading level={2}>Motions and votes</Heading>
      <Text tone="muted">Only lots present in person or by proxy can vote. One vote per lot. A directed proxy's vote is cast as the owner chose. Close the vote to record the result: it passes with more yes than no votes.</Text>
      {barred.length > 0 && (
        <InlineNotification
          kind="warning"
          title={`${barred.map((l) => l.address).join(", ")} can't vote.`}
          subtitle="Assessments more than 30 days past due (bylaws 3.1.6), as marked on the Members page. Only board members and the property manager see this."
        />
      )}
      {notYetMoved.length > 0 && (
        <ContainedList label="From the agenda" className="no-print">
          {notYetMoved.map((a) => (
            <ContainedListItem key={a.id} action={<Button size="sm" variant="secondary" onClick={() => addMotion(iso, a.text, a.id)}>Add motion</Button>}>
              {a.text}
            </ContainedListItem>
          ))}
        </ContainedList>
      )}
      <form
        className="no-print flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault()
          const t = text.trim()
          if (!t) return
          addMotion(iso, t)
          setText("")
        }}
      >
        <TextInput className="w-full sm:flex-1" label="Motion" placeholder="Approve 2027 budget" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" size={phone ? "xl" : "md"} fullWidth={phone} disabled={!text.trim()}>Add motion</Button>
      </form>

      {motions.length === 0 && <Text tone="muted">No motions yet.</Text>}
      {motions.map(([id, m], i) => {
        // A directed proxy's choice stands in for the lot's vote and can't be changed at the meeting.
        const directed = (lot: string) => proxyByLot[lot]?.type === "directed" ? proxyByLot[lot].directions?.[id] : undefined
        const votes: Record<string, Vote> = { ...(m.votes ?? {}) }
        for (const l of present) { const d = directed(l.address); if (d) votes[l.address] = d }
        const count = (c: Vote) => present.filter((l) => votes[l.address] === c).length
        const closed = m.result
        // A closed vote shows the tally frozen at closing, not today's roll call.
        const yes = closed ? closed.yes : count("yes"), no = closed ? closed.no : count("no"), abstain = closed ? closed.abstain : count("abstain")
        const people = (current?: string) =>
          present.map((l) => l.address).concat(current && !present.some((l) => l.address === current) ? [current] : [])
            .map((a) => ({ value: a, label: a }))
        return (
          <Tile key={id}>
            <Stack gap="md">
              <Inline justify="between" wrap>
                <Heading level={3}>{i + 1}. {m.text}</Heading>
                <Button className="no-print" size="sm" variant="danger-ghost" onClick={() => setRemoving(id)}>Remove motion</Button>
              </Inline>
              <div className="grid gap-3 sm:grid-cols-2">
                <Dropdown
                  label="Moved by"
                  placeholder="Choose a lot"
                  items={people(m.movedBy)}
                  value={m.movedBy}
                  disabled={!!closed}
                  onValueChange={(v) => setMotionPerson(iso, id, "movedBy", v)}
                />
                <Dropdown
                  label="Seconded by"
                  placeholder="Choose a lot"
                  items={people(m.secondedBy)}
                  value={m.secondedBy}
                  disabled={!!closed}
                  onValueChange={(v) => setMotionPerson(iso, id, "secondedBy", v)}
                />
              </div>
              <Inline justify="between" wrap>
                <Text variant="headline">
                  Yes {yes} · No {no} · Abstain {abstain}
                  {!closed && ` · Not voted ${present.length - yes - no - abstain}`}
                </Text>
                {closed && (
                  <StatusIndicator kind={closed.outcome === "passed" ? "success" : "error"}>
                    {closed.outcome === "passed" ? "Passed" : "Failed"} at {time(closed.at)}
                  </StatusIndicator>
                )}
              </Inline>
              {inRoom.length === 0 && !closed && <Text tone="muted">Mark lots present to enable voting.</Text>}
              {present.map((lot) => (
                <Inline key={lot.address} justify="between" wrap>
                  <Stack gap="none">
                    <Text>{lot.address}</Text>
                    {proxyByLot[lot.address] && (
                      <Text variant="footnote" tone="muted">
                        {directed(lot.address)
                          ? `Directed by proxy: ${directed(lot.address)![0].toUpperCase() + directed(lot.address)!.slice(1)}`
                          : `Proxy held by ${holderLabel(proxyByLot[lot.address])}`}
                      </Text>
                    )}
                  </Stack>
                  <Inline gap="sm" role="group" aria-label={`Vote for ${lot.address}`} className={phone ? "grid w-full grid-cols-3" : undefined}>
                    {(["yes", "no", "abstain"] as const).map((c) => (
                      <Button
                        key={c}
                        size={phone ? "xl" : "sm"}
                        variant={votes[lot.address] === c ? "primary" : "secondary"}
                        aria-pressed={votes[lot.address] === c}
                        disabled={!!closed || !!directed(lot.address)}
                        onClick={() => castVote(iso, id, lot.address, c, votes[lot.address])}
                      >
                        {c[0].toUpperCase() + c.slice(1)}
                      </Button>
                    ))}
                  </Inline>
                </Inline>
              ))}
              <div className="no-print">
                {closed ? (
                  <Button variant="ghost" onClick={() => reopenVote(iso, id)}>Reopen vote</Button>
                ) : (
                  <Button
                    variant="secondary"
                    disabled={yes + no + abstain === 0}
                    onClick={() => closeVote(iso, id, yes, no, abstain)}
                  >
                    Close vote
                  </Button>
                )}
              </div>
            </Stack>
          </Tile>
        )
      })}

      <ConfirmModal
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove motion?"
        description="This removes the motion and its votes for everyone with this page open."
        confirmLabel="Remove motion"
        danger
        onConfirm={() => removing && removeMotion(iso, removing)}
      />
    </Stack>
  )
}

function Notes({ meeting }: { meeting: Meeting }) {
  const [value, setValue] = useState(meeting.notes ?? "")
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle")
  const focused = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  // Pull in remote edits only while this box is not being typed in.
  useEffect(() => {
    if (!focused.current) setValue(meeting.notes ?? "")
  }, [meeting.notes])

  return (
    <Stack gap="sm">
      <Heading level={2}>Meeting notes</Heading>
      <TextArea
        label="Notes"
        hideLabel
        rows={8}
        placeholder="Discussion, decisions, action items"
        value={value}
        onFocus={() => (focused.current = true)}
        onBlur={() => (focused.current = false)}
        onChange={(e) => {
          const v = e.target.value
          setValue(v)
          setState("saving")
          clearTimeout(timer.current)
          timer.current = setTimeout(() => {
            saveNotes(iso, v).then(() => setState("saved")).catch(() => setState("failed"))
          }, 700)
        }}
      />
      <div aria-live="polite" className="no-print min-h-6">
        {state === "saving" && <InlineLoading description="Saving" />}
        {state === "saved" && <StatusIndicator kind="success" size="sm">Saved</StatusIndicator>}
        {state === "failed" && <StatusIndicator kind="error" size="sm">Not saved. Check your connection.</StatusIndicator>}
      </div>
    </Stack>
  )
}

/** The meeting's state and its one next step: call to order, adjourn, or reopen. */
function MeetingControl({ meeting, present, byProxy, quorum, met }: { meeting: Meeting; present: number; byProxy: number; quorum: number; met: boolean }) {
  const [confirm, setConfirm] = useState<"no-quorum" | "adjourn" | null>(null)
  const { calledToOrder, adjourned } = meeting

  const call = async () => {
    await callToOrder(iso, present, quorum, byProxy)
    toast({ kind: "success", title: "Meeting called to order", action: { label: "Undo", onClick: () => undoCallToOrder(iso) } })
  }

  return (
    <Inline justify="between" wrap className="no-print">
      {adjourned ? (
        <StatusIndicator kind="success">Adjourned at {time(adjourned.at)}</StatusIndicator>
      ) : calledToOrder ? (
        <StatusIndicator kind="in-progress">Called to order at {time(calledToOrder.at)}</StatusIndicator>
      ) : (
        <StatusIndicator kind="not-started">Not called to order</StatusIndicator>
      )}
      {adjourned ? (
        <Button variant="ghost" onClick={() => reopenMeeting(iso)}>Reopen meeting</Button>
      ) : calledToOrder ? (
        <Button variant="secondary" onClick={() => setConfirm("adjourn")}>Adjourn meeting</Button>
      ) : (
        <Button icon={Time} onClick={() => (met ? call() : setConfirm("no-quorum"))}>Call to order</Button>
      )}

      <ConfirmModal
        open={confirm === "no-quorum"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Call to order without quorum?"
        description={`${present} of the ${quorum} lots needed are present. Votes taken without quorum may not count.`}
        confirmLabel="Call to order"
        onConfirm={call}
      />
      <ConfirmModal
        open={confirm === "adjourn"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Adjourn meeting?"
        description="This records the time for everyone with this page open. The draft minutes below are then complete. You can reopen the meeting if needed."
        confirmLabel="Adjourn meeting"
        onConfirm={() => adjourn(iso)}
      />
    </Inline>
  )
}

const motionsInOrder = (meeting: Meeting) => Object.entries(meeting.motions ?? {}).sort((a, b) => a[1].created - b[1].created)

function motionDetail(m: Motion) {
  const who = [m.movedBy && `Moved by ${m.movedBy}.`, m.secondedBy && `Seconded by ${m.secondedBy}.`].filter(Boolean).join(" ")
  const r = m.result
  const result = r
    ? `${r.outcome === "passed" ? "Passed" : "Failed"}: ${r.yes} yes, ${r.no} no, ${r.abstain} abstain.`
    : "Vote not closed."
  return [who, result].filter(Boolean).join(" ")
}

/** Everything that happened, in time order, from call to order to adjournment. */
function minuteEvents(meeting: Meeting, lots: Lot[]) {
  const c = meeting.calledToOrder!
  const events: (TimelineEvent & { ms: number; plain: string })[] = []
  const opened = `${c.present} of ${lots.length} lots present${c.byProxy ? `, ${c.byProxy} by proxy` : ""}. Quorum is ${c.quorum}: ${c.present >= c.quorum ? "met" : "not met"}.`
  events.push({ id: "call", ms: ms(c.at), date: time(c.at), title: "Called to order", children: opened, plain: `Called to order. ${opened}` })
  for (const [id, a] of Object.entries(meeting.arrivals ?? {})) {
    const what = `${a.lot} ${a.present ? "arrived" : "left"}`
    events.push({ id, ms: ms(a.at), date: time(a.at), title: what, plain: `${what}.` })
  }
  motionsInOrder(meeting).forEach(([id, m], i) => {
    const detail = motionDetail(m)
    events.push({
      id,
      ms: m.created,
      date: time(m.created),
      title: `Motion ${i + 1}: ${m.text}`,
      children: detail,
      tone: m.result ? (m.result.outcome === "passed" ? "success" : "error") : undefined,
      plain: `Motion ${i + 1}: ${m.text}. ${detail}`,
    })
  })
  if (meeting.adjourned) {
    events.push({ id: "adjourn", ms: ms(meeting.adjourned.at), date: time(meeting.adjourned.at), title: "Adjourned", plain: "Adjourned." })
  }
  return events.sort((a, b) => a.ms - b.ms)
}

function minutesText(meeting: Meeting, lots: Lot[]) {
  const lines = [`Island Creek HOA meeting, ${display}`, "", ...minuteEvents(meeting, lots).map((e) => `${e.date}  ${e.plain}`)]
  if (meeting.notes?.trim()) lines.push("", "Notes", meeting.notes.trim())
  return lines.join("\n")
}

function Minutes({ meeting, lots }: { meeting: Meeting; lots: Lot[] }) {
  return (
    <Stack gap="md">
      <Heading level={2}>Draft minutes</Heading>
      <Text tone="muted">
        Built from the roll call as the meeting runs. Check them, then copy them into the minutes for approval at the next meeting.
      </Text>
      {/* Read forward, like minutes: call to order first, adjournment last. */}
      <Timeline label="Draft minutes" events={minuteEvents(meeting, lots)} />
    </Stack>
  )
}
