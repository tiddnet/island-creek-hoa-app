import { useEffect, useState } from "react"
import { Stack } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Button, ButtonSet } from "@/components/vita/button"
import { NumberInput } from "@/components/vita/number-input"
import { ContainedList, ContainedListItem } from "@/components/vita/contained-list"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { Dropdown } from "@/components/vita/dropdown"
import { RadioGroup, RadioButton } from "@/components/vita/radio-button"
import { InlineLoading } from "@/components/vita/loading"
import { EmptyState } from "@/components/vita/empty-state"
import { ConfirmModal, Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalAction } from "@/components/vita/modal"
import { Document, Link as LinkIcon } from "@/components/vita/icons"
import { CalendarEvent } from "@/components/vita/pictograms"
import { linkMotion, unlinkMotion, listMeetings, money, type Project, type MotionLink, type Bid } from "@/lib/projects"
import { recordResult, type Meeting } from "@/lib/meeting"
import { useAccess } from "@/shared/SiteGate"
import { formatDay } from "@/lib/dates"

const kindLabel: Record<MotionLink["kind"], string> = {
  approve: "Approves the project",
  award: "Awards a bid",
  other: "Related",
}

export function MeetingsTab({ project, links, meetings, bids }: {
  project: Project
  links: [string, MotionLink][]
  meetings: Record<string, Meeting | null>
  bids: Bid[] | undefined
}) {
  const [linking, setLinking] = useState(false)
  const [unlinking, setUnlinking] = useState<string | null>(null)
  const [recording, setRecording] = useState<MotionLink | null>(null)
  // Votes are the board's: the property manager sees results but doesn't enter them (meetings writes are board or owner).
  const board = !!useAccess()?.board

  return (
    <Stack gap="md">
      <Heading level={2}>Meetings</Heading>
      <Text tone="muted">
        Motions from the roll call that decide this project. When an approval passes, the project moves to Approved. When an
        award passes, the vendor is recorded and the project moves to In progress.
      </Text>
      {links.length === 0 ? (
        <EmptyState
          pictogram={CalendarEvent}
          title="No motions linked yet"
          description="Link the motion that approved this project, or propose an award from the Bids tab."
          action={<Button variant="secondary" icon={LinkIcon} onClick={() => setLinking(true)}>Link motion</Button>}
        />
      ) : (
        <ContainedList label="Linked motions" action={<Button size="sm" variant="secondary" icon={LinkIcon} onClick={() => setLinking(true)}>Link motion</Button>}>
          {links.map(([id, l]) => {
            const m = meetings[l.date]?.motions?.[l.motionId]
            const loaded = l.date in meetings
            const r = m?.result
            const bid = l.bidId ? bids?.find((b) => b.id === l.bidId) : undefined
            return (
              <ContainedListItem
                key={id}
                icon={Document}
                tone={r ? (r.outcome === "passed" ? "success" : "error") : "neutral"}
                subtitle={
                  <Stack gap="xs">
                    <span>
                      {formatDay(l.date)} · {kindLabel[l.kind]}
                      {bid ? ` · ${bid.company}, ${money(bid.price)}` : ""}
                    </span>
                    {r ? (
                      <StatusIndicator kind={r.outcome === "passed" ? "success" : "error"} size="sm">
                        {r.outcome === "passed" ? "Passed" : "Failed"} {r.yes} to {r.no}
                        {r.abstain ? `, ${r.abstain} abstain` : ""}
                        {r.recordedBy ? ` · entered by ${r.recordedBy}` : ""}
                      </StatusIndicator>
                    ) : m ? (
                      <StatusIndicator kind="pending" size="sm">Not voted yet</StatusIndicator>
                    ) : null}
                  </Stack>
                }
                action={
                  <ButtonSet>
                    {board && m && !r && <Button size="sm" variant="secondary" onClick={() => setRecording(l)}>Record result</Button>}
                    <Button size="sm" variant="ghost" onClick={() => setUnlinking(id)}>Unlink</Button>
                  </ButtonSet>
                }
              >
                {m?.text ?? (loaded ? "Motion removed from the roll call" : "Loading motion")}
              </ContainedListItem>
            )
          })}
        </ContainedList>
      )}
      <RecordResult key={recording ? `${recording.date}/${recording.motionId}` : "closed"} link={recording} text={recording ? meetings[recording.date]?.motions?.[recording.motionId]?.text : undefined} onClose={() => setRecording(null)} />
      <LinkMotion project={project} bids={bids} open={linking} onOpenChange={setLinking} />
      <ConfirmModal
        open={unlinking !== null}
        onOpenChange={(o) => !o && setUnlinking(null)}
        title="Unlink motion?"
        description="The motion stays in the meeting's roll call. Changes it already made to the project stay too."
        confirmLabel="Unlink motion"
        onConfirm={() => unlinking && unlinkMotion(project.id, unlinking)}
      />
    </Stack>
  )
}

function LinkMotion({ project, bids, open, onOpenChange }: { project: Project; bids: Bid[] | undefined; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [list, setList] = useState<{ date: string; meeting: Meeting }[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [date, setDate] = useState<string>()
  const [motionId, setMotionId] = useState<string>()
  const [kind, setKind] = useState<MotionLink["kind"]>("approve")
  const [bidId, setBidId] = useState<string>()

  useEffect(() => {
    if (!open) return
    setFailed(false)
    listMeetings().then((l) => setList(l.filter((m) => Object.keys(m.meeting.motions ?? {}).length > 0)), () => setFailed(true))
  }, [open])

  const meeting = list?.find((m) => m.date === date)?.meeting
  const motions = Object.entries(meeting?.motions ?? {}).sort((a, b) => a[1].created - b[1].created)
  const ready = date && motionId && (kind !== "award" || bidId)

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent>
        <ModalHeader title="Link motion" description="Choose a motion recorded on a meeting's roll call." />
        <ModalBody>
          {failed ? (
            <Text tone="muted">Can't load meetings. Check your connection and try again.</Text>
          ) : !list ? (
            <InlineLoading description="Loading meetings" />
          ) : list.length === 0 ? (
            <Text tone="muted">No meetings with motions yet. Add the motion on the roll call first.</Text>
          ) : (
            <Stack gap="md">
              <Dropdown
                label="Meeting"
                placeholder="Choose a meeting"
                items={list.map((m) => ({ value: m.date, label: formatDay(m.date), meta: `${Object.keys(m.meeting.motions ?? {}).length} motions` }))}
                value={date}
                onValueChange={(v) => { setDate(v); setMotionId(undefined) }}
              />
              <Dropdown
                label="Motion"
                placeholder="Choose a motion"
                disabled={!date}
                items={motions.map(([id, m], i) => ({ value: id, label: `${i + 1}. ${m.text}` }))}
                value={motionId}
                onValueChange={setMotionId}
              />
              <RadioGroup legend="What it decides" value={kind} onValueChange={(v) => setKind(v as MotionLink["kind"])}>
                <RadioButton value="approve" label="Approves the project" />
                <RadioButton value="award" label="Awards a bid" disabled={!bids?.length} helperText={bids?.length ? undefined : "No bids yet."} />
                <RadioButton value="other" label="Related" helperText="Shown in the project's meetings, changes nothing." />
              </RadioGroup>
              {kind === "award" && (
                <Dropdown
                  label="Bid"
                  placeholder="Choose a bid"
                  items={(bids ?? []).map((b) => ({ value: b.id, label: b.company, meta: money(b.price) }))}
                  value={bidId}
                  onValueChange={setBidId}
                />
              )}
            </Stack>
          )}
        </ModalBody>
        <ModalFooter>
          <ModalAction
            disabled={!ready}
            onAction={() => linkMotion(project.id, { date: date!, motionId: motionId!, kind, ...(kind === "award" && { bidId }) })}
          >
            Link motion
          </ModalAction>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}

/** For a vote already taken, at a meeting before the app or on paper: the board enters the counts from the minutes. */
function RecordResult({ link, text, onClose }: { link: MotionLink | null; text?: string; onClose: () => void }) {
  const access = useAccess()
  const [yes, setYes] = useState<number | null>(null)
  const [no, setNo] = useState<number | null>(0)
  const [abstain, setAbstain] = useState<number | null>(0)
  const ready = yes != null && no != null && abstain != null && yes + no > 0
  const passes = ready && yes! > no!
  return (
    <Modal open={!!link} onOpenChange={(o) => !o && onClose()}>
      <ModalContent>
        <ModalHeader
          title="Record result"
          description={link ? `${text ?? "Motion"}, at the ${formatDay(link.date)} meeting. Enter the vote from the minutes.` : undefined}
        />
        <ModalBody>
          <Stack gap="md">
            <NumberInput label="Yes" min={0} max={99} value={yes} onValueChange={setYes} />
            <NumberInput label="No" min={0} max={99} value={no} onValueChange={setNo} />
            <NumberInput label="Abstain" min={0} max={99} value={abstain} onValueChange={setAbstain} />
            {ready ? (
              <StatusIndicator kind={passes ? "success" : "error"} size="sm">
                {passes ? `Passes ${yes} to ${no}` : `Fails ${yes} to ${no}`}
              </StatusIndicator>
            ) : (
              <Text tone="muted">It passes with more yes than no votes.</Text>
            )}
          </Stack>
        </ModalBody>
        <ModalFooter>
          <ModalAction
            disabled={!ready || !access}
            onAction={() => link && access && recordResult(link.date, link.motionId, yes!, no!, abstain!, access.user.email ?? "")}
          >
            Record result
          </ModalAction>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
