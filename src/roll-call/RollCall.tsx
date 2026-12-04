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
import { InlineNotification } from "@/components/vita/notification"
import { ConfirmModal } from "@/components/vita/modal"
import { InlineLoading } from "@/components/vita/loading"
import { SiteNav } from "@/shared/SiteNav"
import { Home } from "@/components/vita/icons"
import { usePhone } from "@/components/vita/hooks/use-media"
import {
  DEFAULT_QUORUM, today, useRoster, useMeeting, verifiedDate, setPresent, setQuorum, clearPresent,
  saveNotes, addMotion, removeMotion, castVote, type Lot, type Meeting, type Vote,
} from "@/lib/meeting"

const { iso, display } = today()

function formatDay(d: string) {
  const [y, m, day] = d.split("-").map(Number)
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}

export function RollCall() {
  const { lots, error: rosterError } = useRoster()
  const { meeting, error: meetingError } = useMeeting(iso)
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
  if (!lots || !meeting) {
    return (
      <Container className="py-5">
        <InlineLoading description="Loading lots" />
      </Container>
    )
  }

  const checked = meeting.checked ?? {}
  const quorum = meeting.quorum ?? DEFAULT_QUORUM
  const present = lots.filter((l) => checked[l.address])
  const short = quorum - present.length
  const met = short <= 0
  const verified = verifiedDate(lots)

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
            {verified
              ? `Lot list verified against Dare County records on ${formatDay(verified)}.`
              : "Lot list verification date not recorded."}
          </HelperText>

          <ContainedList label="Lots">
            {lots.map((lot) => (
              <ContainedListItem
                key={lot.address}
                icon={Home}
                tone={checked[lot.address] ? "success" : "neutral"}
                subtitle={[lot.owner, lot.house].filter(Boolean).join(" · ")}
                action={
                  <Toggle
                    hideLabel
                    label={`${lot.address} present`}
                    stateText={phone ? undefined : { on: "Present", off: "Not present" }}
                    checked={!!checked[lot.address]}
                    onCheckedChange={(v) => setPresent(iso, lot.address, v)}
                  />
                }
              >
                {lot.address}
              </ContainedListItem>
            ))}
          </ContainedList>

          <Motions meeting={meeting} present={present} />
          <Notes meeting={meeting} />

          <ButtonSet className="no-print">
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

function Motions({ meeting, present }: { meeting: Meeting; present: Lot[] }) {
  const phone = usePhone()
  const [text, setText] = useState("")
  const [removing, setRemoving] = useState<string | null>(null)
  const motions = Object.entries(meeting.motions ?? {}).sort((a, b) => a[1].created - b[1].created)

  return (
    <Stack gap="md">
      <Heading level={2}>Motions and votes</Heading>
      <Text tone="muted">Only lots marked present can vote. One vote per lot.</Text>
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
        const votes = m.votes ?? {}
        const count = (c: Vote) => present.filter((l) => votes[l.address] === c).length
        const yes = count("yes"), no = count("no"), abstain = count("abstain")
        return (
          <Tile key={id}>
            <Stack gap="md">
              <Inline justify="between" wrap>
                <Heading level={3}>{i + 1}. {m.text}</Heading>
                <Button className="no-print" size="sm" variant="danger-ghost" onClick={() => setRemoving(id)}>Remove motion</Button>
              </Inline>
              <Text variant="headline">
                Yes {yes} · No {no} · Abstain {abstain} · Not voted {present.length - yes - no - abstain}
              </Text>
              {present.length === 0 && <Text tone="muted">Mark lots present to enable voting.</Text>}
              {present.map((lot) => (
                <Inline key={lot.address} justify="between" wrap>
                  <Text>{lot.address}</Text>
                  <Inline gap="sm" role="group" aria-label={`Vote for ${lot.address}`} className={phone ? "grid w-full grid-cols-3" : undefined}>
                    {(["yes", "no", "abstain"] as const).map((c) => (
                      <Button
                        key={c}
                        size={phone ? "xl" : "sm"}
                        variant={votes[lot.address] === c ? "primary" : "secondary"}
                        aria-pressed={votes[lot.address] === c}
                        onClick={() => castVote(iso, id, lot.address, c, votes[lot.address])}
                      >
                        {c[0].toUpperCase() + c.slice(1)}
                      </Button>
                    ))}
                  </Inline>
                </Inline>
              ))}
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
