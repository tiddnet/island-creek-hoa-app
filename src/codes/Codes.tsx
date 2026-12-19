import { useMemo, useState } from "react"
import type { User } from "firebase/auth"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Button, ButtonSet } from "@/components/vita/button"
import { Tile } from "@/components/vita/tile"
import { TextInput, TextArea } from "@/components/vita/text-input"
import { Checkbox } from "@/components/vita/checkbox"
import { DatePicker } from "@/components/vita/date-picker"
import { ContainedList, ContainedListItem } from "@/components/vita/contained-list"
import { StructuredList } from "@/components/vita/structured-list"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { Timeline, type TimelineEvent } from "@/components/vita/timeline"
import { RollingText } from "@/components/vita/animated"
import { EmptyState } from "@/components/vita/empty-state"
import { InlineNotification, toast } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { HelperText } from "@/components/vita/helper-text"
import { CodeSnippet } from "@/components/vita/code-snippet"
import { Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalAction, ConfirmModal } from "@/components/vita/modal"
import { Add, Paste, Edit, Time, Password } from "@/components/vita/icons"
import { CalendarDate, Unlock_01 } from "@/components/vita/pictograms"
import { SiteNav } from "@/shared/SiteNav"
import { useAccess } from "@/shared/SiteGate"
import { formatDay, toIso } from "@/lib/dates"
import { BRIDGE_URL } from "@/lib/bridge"
import {
  usePoolCodes, useCodeLog, useCodeMail, useAssistantKeys, createAssistantKey, revokeAssistantKey, connectorUrl, type AssistantKey,
  splitSchedule, lastSet, isCode, saveCodes, markSet, parseList, type PoolCode, type LogEntry,
} from "@/lib/codes"

const when = (t: { toDate(): Date } | undefined) =>
  t?.toDate().toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) ?? ""
const shortDay = (t: { toDate(): Date } | undefined) => t?.toDate().toLocaleDateString("en-US", { month: "long", day: "numeric" }) ?? ""

/**
 * The pool and marina code: one code for both gates, on a monthly rotation. Owners and rental companies see the
 * code now and the ones coming up. The board, the property manager and maintenance also change it, record when
 * it's set at the gates, and see every change in the log.
 */
export function Codes() {
  return (
    <>
      <PageHeader
        title="Pool and marina code"
        description="One code opens the pool and the marina gates. It changes on the 1st of each month from May to October."
        actions={<SiteNav current="codes" />}
      />
      <Container className="py-5">
        <CodesBody />
      </Container>
    </>
  )
}

function CodesBody() {
  const access = useAccess()
  const keeper = !!access && (access.staff || access.maintenance)
  // A Spencer's Cove member (and nothing more) sees only the codes their dues cover.
  const through = access && !keeper && !access.owner && !access.rentalCompany ? access.coveThrough : undefined
  const { codes, error } = usePoolCodes({ through, keeper })
  const [editing, setEditing] = useState<PoolCode | "new" | null>(null)
  const [pasting, setPasting] = useState(false)
  const [changingNow, setChangingNow] = useState(false)
  const [removing, setRemoving] = useState<PoolCode | null>(null)

  if (!access) return <InlineLoading description="Checking login" />
  if (error === "denied") {
    return (
      <InlineNotification
        kind="warning"
        title="The Firestore rules need updating."
        subtitle="The rules published in Firebase are older than this page. In the Firebase Console, open Firestore Database, then Rules, paste in the latest firestore.rules from the repository, and select Publish."
      />
    )
  }
  if (error) return <InlineNotification kind="error" title="Can't load the code." subtitle="Check your connection and reload the page." />
  if (!codes) return <InlineLoading description="Loading the code" />

  const user = access.user
  const { current, upcoming } = splitSchedule(codes)
  const onGates = lastSet(codes)
  const planActions = keeper ? (
    <ButtonSet>
      <Button variant="secondary" icon={Add} onClick={() => setEditing("new")}>Add a code</Button>
      <Button variant="secondary" icon={Paste} onClick={() => setPasting(true)}>Paste a list</Button>
    </ButtonSet>
  ) : undefined

  return (
    <Stack gap="xl">
      <CodeNow
        current={current}
        next={upcoming[0]}
        onGates={onGates}
        keeper={keeper}
        onSet={async (c) => { await markSet(user, c); toast({ kind: "success", title: `Recorded ${c.code} as set at the gates` }) }}
        onChangeNow={() => setChangingNow(true)}
      />

      <Stack gap="md">
        {upcoming.length === 0 ? (
          <>
            <Inline justify="between" wrap>
              <Heading level={2}>Coming up</Heading>
              {planActions}
            </Inline>
            <EmptyState
              size="sm"
              pictogram={CalendarDate}
              title="No codes planned yet"
              description={keeper ? "Add the next code, or paste the whole rotation, so rental companies can plan ahead."
                : through ? `No codes planned through ${formatDay(through)}, when your dues end. The code above stays in effect until then.`
                : "The code above stays in effect until a new one is posted."}
            />
          </>
        ) : (
          <ContainedList label="Coming up" action={planActions}>
            {upcoming.map((c) => (
              <ContainedListItem
                key={c.id}
                icon={Time}
                subtitle={[`From ${formatDay(c.id)}`, c.note].filter(Boolean).join(" · ")}
                action={keeper ? (
                  <ButtonSet>
                    <Button size="sm" variant="ghost" icon={Edit} onClick={() => setEditing(c)}>Edit</Button>
                    <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(c)}>Remove</Button>
                  </ButtonSet>
                ) : undefined}
              >
                {c.code}
              </ContainedListItem>
            ))}
          </ContainedList>
        )}
        {!keeper && <Text tone="muted">Each code starts at midnight on its date. The board may change a code before then; this page always shows the latest.</Text>}
        {through && <Text tone="muted">{`Your Spencer's Cove dues are paid through ${formatDay(through)}, so you see the codes up to then. Later codes show here once the property manager records your next dues.`}</Text>}
      </Stack>

      {keeper && <AssistantAccess user={user} />}

      {keeper && <ChangeLog />}

      {keeper && (
        <>
          <CodeModal user={user} codes={codes} editing={editing} onClose={() => setEditing(null)} />
          <PasteModal user={user} codes={codes} open={pasting} onClose={() => setPasting(false)} />
          <ChangeNowModal user={user} codes={codes} open={changingNow} onClose={() => setChangingNow(false)} />
          <ConfirmModal
            open={removing !== null}
            onOpenChange={(o) => !o && setRemoving(null)}
            title={removing ? `Remove the ${formatDay(removing.id)} code?` : "Remove code?"}
            description="The code before it stays in effect until the next one. The change log keeps a record."
            confirmLabel="Remove code"
            danger
            onConfirm={() => removing && saveCodes(user, [{ startsOn: removing.id, code: removing.code, action: "removed" }], codes)}
          />
        </>
      )}
    </Stack>
  )
}

/** The code to use today, and whether the keypads have been reset to it. */
function CodeNow({ current, next, onGates, keeper, onSet, onChangeNow }: {
  current: PoolCode | undefined
  next: PoolCode | undefined
  onGates: PoolCode | undefined
  keeper: boolean
  onSet: (c: PoolCode) => Promise<void>
  onChangeNow: () => void
}) {
  if (!current) {
    return (
      <EmptyState
        pictogram={Unlock_01}
        title="No code posted yet"
        description={keeper ? "Add the code that's on the gates now, then the ones coming up." : "Ask the board for the code. It appears here once it's posted."}
        action={keeper ? <Button icon={Add} onClick={onChangeNow}>Add today's code</Button> : undefined}
      />
    )
  }
  const set = !!current.setAt
  // The gates may still have an older code until maintenance resets them.
  const stillOld = !set && onGates && onGates.code !== current.code ? onGates : undefined
  return (
    <Tile>
      <Stack gap="md">
        <Stack gap="xs">
          <Text tone="muted">Code now</Text>
          <Text variant="display" as="p"><RollingText text={current.code} /></Text>
          <Text tone="muted">
            {`In effect since ${formatDay(current.id)}`}
            {next ? `. Changes to ${next.code} on ${formatDay(next.id)}.` : "."}
          </Text>
          {current.note && <Text>{current.note}</Text>}
        </Stack>
        {set ? (
          <StatusIndicator kind="success">{`Set at the gates ${shortDay(current.setAt)}${keeper ? ` by ${current.setBy}` : ""}`}</StatusIndicator>
        ) : (
          <Stack gap="xs">
            <StatusIndicator kind="warning">Not yet set at the gates</StatusIndicator>
            {stillOld && <HelperText>{`Until it is, the gates may still open with ${stillOld.code}.`}</HelperText>}
          </Stack>
        )}
        {keeper && (
          <ButtonSet>
            {!set && <Button onAction={() => onSet(current)}>Mark as set at the gates</Button>}
            <Button variant="secondary" onClick={onChangeNow}>Change the code today</Button>
          </ButtonSet>
        )}
      </Stack>
    </Tile>
  )
}

/**
 * For whoever keeps the code: keys that let their AI assistant (Muse, Claude, ChatGPT or any other) read and change the
 * codes, and how the code emails to owners, rental companies and Spencer's Cove members are going (apps-script/Code.gs).
 */
function AssistantAccess({ user }: { user: User }) {
  const { keys, reload } = useAssistantKeys(user, true)
  const mail = useCodeMail(user, true)
  const [label, setLabel] = useState("")
  const [made, setMade] = useState<{ key: string; label: string } | null>(null)
  const [revoking, setRevoking] = useState<AssistantKey | null>(null)
  if (keys === undefined || mail === undefined) return <InlineLoading description="Loading assistant access" />
  if (keys === null) {
    return (
      <Stack gap="md">
        <Heading level={2}>Assistant access</Heading>
        <InlineNotification
          kind="info"
          title="Assistant access isn't turned on yet."
          subtitle="A board member turns it on in the HOA Google account: update the bridge script and deploy a new version, as its README describes."
        />
      </Stack>
    )
  }
  const last = mail?.lastAt ? new Date(mail.lastAt).toLocaleDateString("en-US", { month: "long", day: "numeric" }) : ""
  return (
    <Stack gap="md">
      <Heading level={2}>Assistant access</Heading>
      <Text>Let your AI assistant check and change the codes for you. Create a key, then add its connector link to your assistant as a custom connector (MCP). Anyone with the link can change the codes, so keep it private.</Text>
      <Text tone="muted">Each key works for 90 days and makes up to 10 changes a day. It can't change a code that has already started. Every change is emailed to the board, the property manager and you, so revoke the key if one surprises you.</Text>
      {made ? (
        <Tile>
          <Stack gap="md">
            <Stack gap="xs">
              <Heading level={3}>{`Key for ${made.label}`}</Heading>
              <Text tone="muted">Copy it now. It isn't shown again.</Text>
            </Stack>
            <Stack gap="xs">
              <Text>Connector link, for assistants that take a custom connector</Text>
              <CodeSnippet>{connectorUrl(made.key)}</CodeSnippet>
            </Stack>
            <Stack gap="xs">
              <Text>For other assistants, give it these instructions</Text>
              <CodeSnippet type="multi">{`To read the Island Creek pool and marina codes, fetch ${connectorUrl(made.key)}&action=codes.list. To add or change one, send a POST to ${BRIDGE_URL} with the JSON {"action": "codes.save", "key": "${made.key}", "starts_on": "2027-06-01", "code": "1234"}. To remove one, use "action": "codes.remove" with "starts_on". Check with me before changing a code.`}</CodeSnippet>
            </Stack>
          </Stack>
        </Tile>
      ) : (
        <Inline gap="sm" align="end" wrap>
          <TextInput label="Assistant name" placeholder="For example, Muse" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
          <Button
            icon={Add}
            onAction={async () => {
              const r = await createAssistantKey(user, label.trim())
              setMade({ key: r.key, label: r.item.label })
              setLabel("")
              reload()
            }}
          >
            Create key
          </Button>
        </Inline>
      )}
      {keys.length > 0 && (
        <ContainedList label="Your assistant keys">
          {keys.map((k) => (
            <ContainedListItem
              key={k.id}
              icon={Password}
              tone={k.expires && k.expires <= new Date().toISOString() ? "warning" : undefined}
              subtitle={[
                k.expires && k.expires <= new Date().toISOString() ? `Expired ${formatDay(k.expires.slice(0, 10))}` : `Expires ${formatDay(k.expires.slice(0, 10))}`,
                k.lastUsed ? `last used ${formatDay(k.lastUsed.slice(0, 10))}` : "not used yet",
              ].join(" · ")}
              action={<Button size="sm" variant="danger-ghost" onClick={() => setRevoking(k)}>Revoke</Button>}
            >
              {k.label}
            </ContainedListItem>
          ))}
        </ContainedList>
      )}
      {mail?.on && (
        <Text tone="muted">
          {`Owners, rental companies and Spencer's Cove members get an email about each new code ${mail.noticeDays} days before it starts, and about a change to today's code within the hour.`}
          {last ? ` Last sent ${last}, to ${mail.lastCount === 1 ? "1 person" : `${mail.lastCount} people`}.` : ""}
        </Text>
      )}
      {mail && mail.waiting > 0 && (
        <StatusIndicator kind="warning">
          {`${mail.waiting === 1 ? "1 person is" : `${mail.waiting} people are`} waiting for tomorrow. The HOA's Gmail sends to about 100 people a day.`}
        </StatusIndicator>
      )}
      <ConfirmModal
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={revoking ? `Revoke the key for ${revoking.label}?` : "Revoke key?"}
        description="The assistant can't read or change the codes with it any more. You can create a new key at any time."
        confirmLabel="Revoke key"
        danger
        onConfirm={async () => { if (revoking) { await revokeAssistantKey(user, revoking.id); if (made) setMade(null); reload() } }}
      />
    </Stack>
  )
}

const actionText: Record<LogEntry["action"], (e: LogEntry) => string> = {
  added: (e) => `Added ${e.code}, from ${formatDay(e.startsOn)}`,
  changed: (e) => `Changed the ${formatDay(e.startsOn)} code to ${e.code}`,
  removed: (e) => `Removed ${e.code}, planned for ${formatDay(e.startsOn)}`,
  set: (e) => `Set ${e.code} at the gates`,
}

/** Every change, newest first: who did it and when. Nobody can edit or remove an entry. */
function ChangeLog() {
  const { log, error } = useCodeLog(true)
  return (
    <Stack gap="md">
      <Heading level={2}>Change log</Heading>
      {error ? (
        <InlineNotification kind="error" title="Can't load the change log." subtitle="Check your connection and reload the page." />
      ) : !log ? (
        <InlineLoading description="Loading the change log" />
      ) : log.length === 0 ? (
        <Text tone="muted">No changes yet. Every code added, changed, removed or set at the gates is recorded here.</Text>
      ) : (
        <Timeline
          label="Change log"
          events={log.map((e): TimelineEvent => ({
            id: e.id,
            date: when(e.at),
            title: actionText[e.action](e),
            children: e.via === "assistant" ? `${e.by}, by assistant` : e.by,
            tone: e.action === "set" ? "success" : undefined,
          }))}
        />
      )}
    </Stack>
  )
}

/** Add a code for a date, or change a planned one. */
function CodeModal({ user, codes, editing, onClose }: { user: User; codes: PoolCode[]; editing: PoolCode | "new" | null; onClose: () => void }) {
  const existing = editing && editing !== "new" ? editing : null
  return (
    <Modal open={editing !== null} onOpenChange={(o) => !o && onClose()}>
      <ModalContent>
        {editing !== null && <CodeForm key={existing?.id ?? "new"} user={user} codes={codes} existing={existing} />}
      </ModalContent>
    </Modal>
  )
}

/** The 1st of the month after the last planned code (or next month), where the next code usually goes. */
function nextFirst(codes: PoolCode[]) {
  const last = codes[codes.length - 1]
  const from = last && last.id > toIso(new Date()) ? new Date(last.id + "T12:00") : new Date()
  return new Date(from.getFullYear(), from.getMonth() + 1, 1)
}

function CodeForm({ user, codes, existing }: { user: User; codes: PoolCode[]; existing: PoolCode | null }) {
  const [day, setDay] = useState<Date | undefined>(existing ? new Date(existing.id + "T12:00") : nextFirst(codes))
  const [code, setCode] = useState(existing?.code ?? "")
  const [note, setNote] = useState(existing?.note ?? "")
  const startsOn = day ? toIso(day) : ""
  const taken = !existing && codes.some((c) => c.id === startsOn)
  const codeOk = isCode(code.trim())
  return (
    <>
      <ModalHeader
        title={existing ? `Edit the ${formatDay(existing.id)} code` : "Add a code"}
        description="Rental companies and owners see it as soon as you save. It takes effect at midnight on its date."
      />
      <ModalBody>
        <Stack gap="md">
          {!existing && (
            <DatePicker
              label="Starts"
              value={day}
              onValueChange={setDay}
              minDate={new Date()}
              invalid={taken}
              invalidText="There's already a code from that day. Edit it instead."
            />
          )}
          <TextInput
            label="Code"
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            invalid={code.trim() !== "" && !codeOk}
            invalidText="Use only the keys on the keypad: digits, letters, * or #."
          />
          <TextInput label="Note" optional maxLength={200} placeholder="For example, why it changed early" value={note} onChange={(e) => setNote(e.target.value)} />
        </Stack>
      </ModalBody>
      <ModalFooter>
        <ModalAction
          disabled={!startsOn || taken || !codeOk}
          onAction={() => saveCodes(user, [{ startsOn, code: code.trim(), note: note.trim(), action: existing ? "changed" : "added" }], codes)}
        >
          {existing ? "Save code" : "Add code"}
        </ModalAction>
      </ModalFooter>
    </>
  )
}

/** Maintenance changes the code off schedule (for example, it got out): a new code from today. */
function ChangeNowModal({ user, codes, open, onClose }: { user: User; codes: PoolCode[]; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()}>
      <ModalContent>{open && <ChangeNowForm user={user} codes={codes} />}</ModalContent>
    </Modal>
  )
}

function ChangeNowForm({ user, codes }: { user: User; codes: PoolCode[] }) {
  const [code, setCode] = useState("")
  const [setNow, setSetNow] = useState(true)
  const today = toIso(new Date())
  const codeOk = isCode(code.trim())
  const replaces = codes.find((c) => c.id === today)
  return (
    <>
      <ModalHeader
        title="Change the code today"
        description="For a change outside the rotation. The new code is in effect from today until the next planned one."
      />
      <ModalBody>
        <Stack gap="md">
          <TextInput
            label="New code"
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            invalid={code.trim() !== "" && !codeOk}
            invalidText="Use only the keys on the keypad: digits, letters, * or #."
          />
          <Checkbox label="I've already set it at the pool and marina gates" checked={setNow} onCheckedChange={(c) => setSetNow(c === true)} />
        </Stack>
      </ModalBody>
      <ModalFooter>
        <ModalAction
          disabled={!codeOk}
          onAction={() => saveCodes(user, [{ startsOn: today, code: code.trim(), action: replaces ? "changed" : "added", setNow }], codes)}
        >
          Change code
        </ModalAction>
      </ModalFooter>
    </>
  )
}

/** Paste the rotation as it's kept today ("May: 1234", one per line) and check it before saving. */
function PasteModal({ user, codes, open, onClose }: { user: User; codes: PoolCode[]; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()}>
      <ModalContent size="lg">{open && <PasteForm user={user} codes={codes} />}</ModalContent>
    </Modal>
  )
}

function PasteForm({ user, codes }: { user: User; codes: PoolCode[] }) {
  const [text, setText] = useState("")
  const rows = useMemo(() => parseList(text), [text])
  const good = rows.filter((r) => r.startsOn && r.code)
  const bad = rows.filter((r) => !(r.startsOn && r.code))
  const today = toIso(new Date())
  const past = good.filter((r) => r.startsOn! < today)
  const toSave = good.filter((r) => r.startsOn! >= today)
  return (
    <>
      <ModalHeader
        title="Paste a list"
        description="One code per line, the way you keep the rotation. A month without a year means its next 1st."
      />
      <ModalBody scroll>
        <Stack gap="md">
          <TextArea
            label="Codes"
            rows={6}
            placeholder={"May: 1234\nJune: 5678\nJuly 2027: 9012"}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {good.length > 0 && (
            <StructuredList
              condensed
              label="Codes to add"
              columns={["Starts", "Code", ""]}
              rows={good.map((r, i) => {
                const prev = codes.find((c) => c.id === r.startsOn)
                return {
                  id: `${r.startsOn}-${i}`,
                  cells: [
                    formatDay(r.startsOn!),
                    r.code,
                    r.startsOn! < today ? <Text key="s" tone="muted">Already started, skipped</Text>
                      : prev && prev.code !== r.code ? <Text key="s" tone="warning">{`Replaces ${prev.code}`}</Text>
                      : prev ? <Text key="s" tone="muted">No change</Text> : "",
                  ],
                }
              })}
            />
          )}
          {bad.length > 0 && (
            <InlineNotification
              kind="warning"
              title={`Can't read ${bad.length === 1 ? "this line" : "these lines"}:`}
              subtitle={bad.map((b) => b.line).join(" · ")}
            />
          )}
          {past.length > 0 && <HelperText>Dates that have already started are skipped. To change today's code, use Change the code today.</HelperText>}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <ModalAction
          disabled={toSave.length === 0 || bad.length > 0}
          onAction={() =>
            saveCodes(
              user,
              toSave
                .filter((r) => codes.find((c) => c.id === r.startsOn)?.code !== r.code)
                .map((r) => ({ startsOn: r.startsOn!, code: r.code!, action: codes.some((c) => c.id === r.startsOn) ? "changed" as const : "added" as const })),
              codes,
            )
          }
        >
          {toSave.length === 1 ? "Add 1 code" : `Add ${toSave.length} codes`}
        </ModalAction>
      </ModalFooter>
    </>
  )
}
