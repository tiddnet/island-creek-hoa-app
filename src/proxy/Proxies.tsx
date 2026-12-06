import { useEffect, useState } from "react"
import type { User } from "firebase/auth"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Button, ButtonSet } from "@/components/vita/button"
import { TextInput } from "@/components/vita/text-input"
import { Dropdown } from "@/components/vita/dropdown"
import { RadioGroup, RadioButton } from "@/components/vita/radio-button"
import { Checkbox } from "@/components/vita/checkbox"
import { DatePicker } from "@/components/vita/date-picker"
import { ContainedList, ContainedListItem } from "@/components/vita/contained-list"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { InlineNotification, toast } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { ConfirmModal } from "@/components/vita/modal"
import { Link } from "@/components/vita/link"
import { usePhone } from "@/components/vita/hooks/use-media"
import { UserFollow } from "@/components/vita/icons"
import { SiteNav } from "@/shared/SiteNav"
import { useRoster, useMeeting, type Lot, type Vote } from "@/lib/meeting"
import { useSettings, PROXY_AMENDMENT, type AgendaItem } from "@/lib/settings"
import { useProxies, fileProxy, revokeProxy, confirmProxy, proxyCounts, holderLabel, ProxyExists, type HolderKind, type Proxy } from "@/lib/proxies"
import { useUser, emailLoginLink, arrivedFromLoginLink, rememberedEmail, finishLogin, logOut } from "@/lib/auth"
import { useIsBoard } from "@/lib/projects"
import { useMyMember, useLotStanding, requestAccess, updateRequest, type Member } from "@/lib/members"
import { BoardGate } from "@/shared/BoardGate"
import { MultiSelect } from "@/components/vita/dropdown"
import { TextArea } from "@/components/vita/text-input"
import { formatDay, fromIso, toIso } from "@/lib/dates"

const base = import.meta.env.BASE_URL
/** Bylaws 3.1.5: no proxy is valid more than 180 days after it was signed. */
const MAX_AGE_DAYS = 180

export function Proxies() {
  const { lots, error: rosterError } = useRoster()
  const { settings, error: settingsError } = useSettings()
  const meetingDate = settings?.nextMeeting
  const { proxies, error: proxyError } = useProxies(meetingDate)
  const { meeting } = useMeeting(meetingDate ?? "none")

  if (rosterError || settingsError || proxyError) {
    return (
      <Container className="py-5">
        <InlineNotification kind="error" title="Can't reach proxies." subtitle="Check your connection and reload the page." />
      </Container>
    )
  }
  if (!lots || !settings || !proxies) {
    return (
      <Container className="py-5">
        <InlineLoading description="Loading proxies" />
      </Container>
    )
  }

  const electronicOn = !!settings.electronicProxies
  const started = meeting?.calledToOrder

  return (
    <>
      <PageHeader
        title="Proxies"
        description={meetingDate ? `Owners' meeting on ${formatDay(meetingDate)}` : undefined}
        actions={<SiteNav current="proxy" />}
      />
      <Container className="py-5">
        <Stack gap="2xl">
          {!meetingDate ? (
            <InlineNotification
              kind="info"
              title="No owners' meeting set."
              subtitle={<>Set the next meeting date in <Link href={`${base}settings.html`}>Board settings</Link> before filing proxies.</>}
            />
          ) : (
            <>
              <Filed proxies={proxies} calledToOrderMs={started?.at.toMillis()} electronicOn={electronicOn} />
              {started ? (
                <InlineNotification
                  kind="info"
                  title="Filing is closed."
                  subtitle="The meeting has been called to order. Proxies must be filed before it starts (bylaws 3.1.5)."
                />
              ) : (
                <FileProxy lots={lots} meetingDate={meetingDate} agenda={settings.agenda ?? []} electronicOn={electronicOn} />
              )}
            </>
          )}
        </Stack>
      </Container>
    </>
  )
}

function Filed({ proxies, calledToOrderMs, electronicOn }: { proxies: (Proxy & { id: string })[]; calledToOrderMs?: number; electronicOn: boolean }) {
  const [revoking, setRevoking] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Proxy & { id: string } | null>(null)
  const user = useUser()
  const board = useIsBoard(user)
  const sorted = [...proxies].sort((a, b) => a.lot.localeCompare(b.lot))
  const counting = sorted.filter((p) => proxyCounts(p, calledToOrderMs, electronicOn)).length

  return (
    <Stack gap="md">
      {sorted.length === 0 ? (
        <>
          <Heading level={2}>Filed proxies</Heading>
          <Text tone="muted">No proxies filed yet.</Text>
        </>
      ) : (
        <ContainedList label={`Filed proxies: ${counting} ${counting === 1 ? "lot counts" : "lots count"} as present`}>
          {sorted.map((p) => {
            const counts = proxyCounts(p, calledToOrderMs, electronicOn)
            // Proxies signed before owners were linked on the Members page still need the Secretary's check.
            const needsCheck = p.method === "electronic" && electronicOn && !p.confirmed && !p.ownerLinked && !p.revoked
            // The board revokes on notice to the person presiding; an owner can revoke the proxy they signed.
            const canRevoke = !!board || (!!user && p.signerUid === user.uid)
            const why = p.revoked
              ? `Revoked ${p.revoked.at.toDate().toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
              : p.method === "electronic" && !electronicOn
                ? "Not counted: electronic proxies are off"
                : needsCheck ? null
                : !counts ? "Not counted: filed after call to order" : null
            return (
              <ContainedListItem
                key={p.id}
                icon={UserFollow}
                tone={counts ? "success" : "neutral"}
                subtitle={[
                  p.ownerName,
                  `${p.type === "directed" ? "Directed" : "General"}, held by ${holderLabel(p)}`,
                  p.method === "electronic"
                    ? `Signed online by ${p.signerEmail} ${p.signedAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
                    : `Paper, dated ${p.datedOn ? formatDay(p.datedOn) : "not recorded"}, witnessed by ${p.witness}`,
                ].join(" · ")}
                action={
                  why ? (
                    <StatusIndicator kind={p.revoked ? "undefined" : "warning"} size="sm">{why}</StatusIndicator>
                  ) : needsCheck && board ? (
                    <ButtonSet>
                      <Button size="sm" variant="secondary" onClick={() => setConfirming(p)}>Confirm owner</Button>
                      <Button size="sm" variant="danger-ghost" onClick={() => setRevoking(p.id)}>Revoke</Button>
                    </ButtonSet>
                  ) : needsCheck ? (
                    <StatusIndicator kind="pending" size="sm">Waiting for the Secretary</StatusIndicator>
                  ) : canRevoke ? (
                    <Button size="sm" variant="danger-ghost" onClick={() => setRevoking(p.id)}>Revoke</Button>
                  ) : undefined
                }
              >
                {p.lot}
              </ContainedListItem>
            )
          })}
        </ContainedList>
      )}
      <Text tone="muted">
        Lots with a proxy count as present for quorum. Only owners the board has linked to a lot can sign online, so their proxies count as filed with the Secretary. A proxy can be revoked only by notice to the person presiding (bylaws 3.1.5).
      </Text>
      <ConfirmModal
        open={confirming !== null}
        onOpenChange={(o) => !o && setConfirming(null)}
        title="Confirm the owner?"
        description={confirming ? `Check that ${confirming.signerEmail}, signing as ${confirming.ownerName}, owns ${confirming.lot}. The proxy then counts as filed with the Secretary.` : undefined}
        confirmLabel="Confirm owner"
        onConfirm={() => confirming && confirmProxy(confirming.id)}
      />
      <ConfirmModal
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title="Revoke proxy?"
        description="Do this when the owner tells the person presiding, or revokes it themselves. The lot no longer counts as present by proxy, and its directed votes are removed."
        confirmLabel="Revoke proxy"
        danger
        onConfirm={() => revoking && revokeProxy(revoking, board ? "presiding officer" : "owner")}
      />
    </Stack>
  )
}

function FileProxy({ lots, meetingDate, agenda, electronicOn }: { lots: Lot[]; meetingDate: string; agenda: AgendaItem[]; electronicOn: boolean }) {
  const [method, setMethod] = useState<"electronic" | "paper">(electronicOn ? "electronic" : "paper")
  useEffect(() => { if (!electronicOn) setMethod("paper") }, [electronicOn])
  const user = useUser()
  // Remounting the form after a filing clears every field, including the pickers.
  const [filed, setFiled] = useState(0)

  return (
    <Stack gap="md">
      <Heading level={2}>File a proxy</Heading>
      {!electronicOn && <InlineNotification kind="warning" title="Electronic proxies are off." subtitle={PROXY_AMENDMENT} />}
      {electronicOn && (
        <RadioGroup legend="How it's signed" value={method} onValueChange={(v) => setMethod(v as "electronic" | "paper")}>
          <RadioButton value="electronic" label="Online, by the owner" helperText="The owner logs in with their email and signs here." />
          <RadioButton value="paper" label="On paper, recorded by the Secretary" helperText="A board member enters a signed, witnessed paper proxy." />
        </RadioGroup>
      )}
      {method === "electronic" ? (
        user === undefined ? (
          <InlineLoading description="Checking login" />
        ) : user === null ? (
          <Login />
        ) : (
          <OwnerCheck user={user} lots={lots}>
            {(ownLots) => <ProxyForm key={`e${filed}`} method="electronic" user={user} lots={lots} ownLots={ownLots} meetingDate={meetingDate} agenda={agenda} onFiled={() => setFiled((n) => n + 1)} />}
          </OwnerCheck>
        )
      ) : (
        <BoardGate what="paper proxies" verb="record">
          {() => <ProxyForm key={`p${filed}`} method="paper" lots={lots} meetingDate={meetingDate} agenda={agenda} onFiled={() => setFiled((n) => n + 1)} />}
        </BoardGate>
      )}
    </Stack>
  )
}

function Login() {
  const [email, setEmail] = useState(rememberedEmail() ?? "")
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)
  const fromLink = arrivedFromLoginLink()

  // Opened from the emailed link on the same device: finish logging in without asking again.
  useEffect(() => {
    const remembered = rememberedEmail()
    if (fromLink && remembered) finishLogin(remembered).catch(() => setFailed(true))
  }, [fromLink])

  return (
    <Stack gap="md">
      <Text>{fromLink ? "Enter the email the login link was sent to." : "Log in with your email to sign a proxy. We'll email you a link; there's no password."}</Text>
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault()
          setFailed(false)
          try {
            if (fromLink) await finishLogin(email.trim())
            else { await emailLoginLink(email.trim()); setSent(true) }
          } catch {
            setFailed(true)
          }
        }}
      >
        <TextInput className="w-full sm:flex-1" type="email" autoComplete="email" label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" disabled={!/^\S+@\S+\.\S+$/.test(email.trim())}>{fromLink ? "Log in" : "Email me a login link"}</Button>
      </form>
      {sent && <InlineNotification kind="success" title="Check your email." subtitle={`We sent a login link to ${email.trim()}. Open it on this device.`} />}
      {failed && <InlineNotification kind="error" title="Couldn't log you in." subtitle="Check the email address, or ask for a new link and use it within an hour." />}
    </Stack>
  )
}

type Choice = Vote | "holder"

function ProxyForm({ method, user, lots, ownLots, meetingDate, agenda, onFiled }: { method: "electronic" | "paper"; user?: User; lots: Lot[]; ownLots?: string[]; meetingDate: string; agenda: AgendaItem[]; onFiled: () => void }) {
  const phone = usePhone()
  // An owner signing online picks from the lots the board linked them to; the only one, if there's one.
  const [lot, setLot] = useState<string | undefined>(ownLots?.length === 1 ? ownLots[0] : undefined)
  const standing = useLotStanding(lot)
  const pastDue = !!standing?.pastDue
  const [ownerName, setOwnerName] = useState("")
  const [holderKind, setHolderKind] = useState<HolderKind>("owner")
  const [holderLot, setHolderLot] = useState<string>()
  const [agentName, setAgentName] = useState("")
  const [type, setType] = useState<"general" | "directed">("general")
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [witness, setWitness] = useState("")
  const [datedOn, setDatedOn] = useState<Date>()
  const [consent, setConsent] = useState(false)
  const [problem, setProblem] = useState<"exists" | "failed" | null>(null)

  const meeting = fromIso(meetingDate)
  const oldest = new Date(meeting.getTime() - MAX_AGE_DAYS * 86400000)
  // Typed dates skip the calendar's limits, so check here too: dated, not in the future, not over 180 days old at the meeting.
  const datedOk = !!datedOn && datedOn >= oldest && datedOn <= new Date()
  const holderOwner = lots.find((l) => l.address === holderLot)
  const directions = Object.fromEntries(Object.entries(choices).filter(([, c]) => c !== "holder")) as Record<string, Vote>

  const ready =
    !!lot && !pastDue && ownerName.trim().length > 1 &&
    (holderKind === "secretary" || (holderKind === "owner" && !!holderLot) || (holderKind === "agent" && agentName.trim().length > 1)) &&
    (type === "general" || Object.keys(directions).length > 0) &&
    (method === "electronic" ? consent : witness.trim().length > 1 && datedOk)

  const submit = async () => {
    setProblem(null)
    try {
      await fileProxy({
        meeting: meetingDate,
        lot: lot!,
        ownerName: ownerName.trim(),
        holder:
          holderKind === "secretary" ? { kind: "secretary", name: "Secretary" }
          : holderKind === "owner" ? { kind: "owner", name: holderOwner!.owner, lot: holderLot }
          : { kind: "agent", name: agentName.trim() },
        type,
        directions: type === "directed" ? directions : undefined,
        method,
        witness: method === "paper" ? witness.trim() : undefined,
        datedOn: method === "paper" ? toIso(datedOn!) : undefined,
        consent: method === "electronic" ? true : undefined,
        ownerLinked: method === "electronic" ? true : undefined,
        signerEmail: user?.email ?? undefined,
        signerUid: user?.uid,
      })
      // The form resets, so the result goes in a toast rather than the button.
      toast({ kind: "success", title: "Proxy filed" })
      onFiled()
    } catch (e) {
      setProblem(e instanceof ProxyExists ? "exists" : "failed")
      throw e
    }
  }

  return (
    <Stack gap="lg">
      {user && (
        <Inline justify="between" wrap>
          <Text tone="muted">Logged in as {user.email}</Text>
          <Button variant="ghost" size="sm" onClick={() => logOut()}>Log out</Button>
        </Inline>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Dropdown
          label="Lot"
          placeholder="Choose a lot"
          items={lots.filter((l) => !ownLots || ownLots.includes(l.address)).map((l) => ({ value: l.address, label: l.address, description: l.owner }))}
          value={lot}
          invalid={pastDue}
          invalidText="This lot's assessments are more than 30 days past due, so it can't vote or give a proxy (bylaws 3.1.6). Ask the Treasurer about bringing it up to date."
          onValueChange={(v) => { setLot(v); if (v === holderLot) setHolderLot(undefined) }}
        />
        <TextInput
          label="Owner's full name"
          helperText={method === "electronic" ? "Typing your name signs this proxy." : "As signed on the paper proxy."}
          value={ownerName}
          onChange={(e) => setOwnerName(e.target.value)}
        />
      </div>

      <RadioGroup legend="Proxy holder" value={holderKind} onValueChange={(v) => setHolderKind(v as HolderKind)}>
        <RadioButton value="owner" label="Another owner" />
        <RadioButton value="secretary" label="The Secretary" />
        <RadioButton value="agent" label="Lessee, attorney or management agent" helperText="Only for owners who don't live in Island Creek (bylaws 3.1.5)." />
      </RadioGroup>
      {holderKind === "owner" && (
        <div className="max-w-md">
          <Dropdown
            label="Owner holding the proxy"
            placeholder="Choose a lot"
            items={lots.filter((l) => l.address !== lot).map((l) => ({ value: l.address, label: l.owner, description: l.address }))}
            value={holderLot}
            onValueChange={setHolderLot}
          />
        </div>
      )}
      {holderKind === "agent" && (
        <div className="max-w-md">
          <TextInput label="Holder's name and role" placeholder="Jane Smith, management agent" value={agentName} onChange={(e) => setAgentName(e.target.value)} />
        </div>
      )}

      <RadioGroup legend="Kind of proxy" value={type} onValueChange={(v) => setType(v as "general" | "directed")}>
        <RadioButton value="general" label="General" helperText="The holder votes as they see fit." />
        <RadioButton
          value="directed"
          label="Directed"
          disabled={agenda.length === 0}
          helperText={agenda.length === 0 ? "Needs the agenda, which hasn't been posted yet." : "The owner chooses the vote on each agenda item. Items left to the holder are the holder's choice."}
        />
      </RadioGroup>
      {type === "directed" && (
        <Stack gap="md">
          {agenda.map((a, i) => (
            <RadioGroup
              key={a.id}
              legend={`${i + 1}. ${a.text}`}
              orientation="horizontal"
              value={choices[a.id] ?? "holder"}
              onValueChange={(v) => setChoices((c) => ({ ...c, [a.id]: v as Choice }))}
            >
              <RadioButton value="holder" label="Holder decides" />
              <RadioButton value="yes" label="Yes" />
              <RadioButton value="no" label="No" />
              <RadioButton value="abstain" label="Abstain" />
            </RadioGroup>
          ))}
        </Stack>
      )}

      {method === "paper" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput label="Witness's name" value={witness} onChange={(e) => setWitness(e.target.value)} />
          <DatePicker
            label="Date on the proxy"
            helperText="An undated proxy is void. It must be no more than 180 days before the meeting."
            invalid={!!datedOn && !datedOk}
            invalidText={`Choose a date from ${oldest.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })} to today.`}
            minDate={oldest}
            maxDate={new Date()}
            value={datedOn}
            onValueChange={setDatedOn}
          />
        </div>
      ) : (
        <Checkbox
          checked={consent}
          onCheckedChange={(v) => setConsent(v === true)}
          label="I agree to sign and file this proxy electronically."
          helperText={`For the owners' meeting on ${formatDay(meetingDate)} only. You can revoke it by telling the person presiding.`}
        />
      )}

      {problem === "exists" && (
        <InlineNotification kind="error" title="This lot already has a proxy for this meeting." subtitle="Revoke the filed proxy first, then file the new one." />
      )}
      {problem === "failed" && (
        <InlineNotification kind="error" title="Couldn't file the proxy." subtitle="Check your connection and try again." />
      )}
      <div>
        <Button
          size={phone ? "xl" : "md"}
          fullWidth={phone}
          disabled={!ready}
          feedback={{ loading: "Filing", error: "Not filed" }}
          onAction={submit}
        >
          {method === "electronic" ? "Sign and file proxy" : "Record paper proxy"}
        </Button>
      </div>
    </Stack>
  )
}

/**
 * Only an owner the board has linked to a lot can sign a proxy online. Anyone else asks to be linked here, and
 * the board confirms them on the Members page.
 */
function OwnerCheck({ user, lots, children }: { user: User; lots: Lot[]; children: (ownLots: string[]) => React.ReactNode }) {
  const { member, error } = useMyMember(user)
  if (error) return <InlineNotification kind="error" title="Can't check your lot." subtitle="Check your connection and reload the page." />
  if (member === undefined) return <InlineLoading description="Checking your lot" />
  if (member?.status === "approved" && member.lots?.length) return <>{children(member.lots)}</>

  return (
    <Stack gap="lg">
      <Inline justify="between" wrap>
        <Text tone="muted">Logged in as {user.email}</Text>
        <Button variant="ghost" size="sm" onClick={() => logOut()}>Log out</Button>
      </Inline>
      {member?.status === "declined" || member?.status === "blocked" ? (
        <InlineNotification
          kind="warning"
          title="The board couldn't confirm you own a lot."
          subtitle="Ask the Secretary to check your details, or give the Secretary a signed paper proxy instead."
        />
      ) : (
        <AskToLink key={member?.id ?? "new"} user={user} lots={lots} member={member} />
      )}
    </Stack>
  )
}

function AskToLink({ user, lots, member }: { user: User; lots: Lot[]; member: Member | null }) {
  const [name, setName] = useState(member?.name ?? "")
  const [claimed, setClaimed] = useState<string[]>(member?.lotsClaimed ?? [])
  const [note, setNote] = useState(member?.note ?? "")
  const unchanged = !!member && name.trim() === member.name && note.trim() === (member.note ?? "") && claimed.join() === (member.lotsClaimed ?? []).join()
  const ready = name.trim().length > 1 && claimed.length > 0 && claimed.length <= 4 && !unchanged

  return (
    <Stack gap="md">
      {member ? (
        <InlineNotification
          kind="info"
          title="Waiting for the board to confirm you."
          subtitle="A board member checks that you own the lot, usually before the meeting. Once they do, you can sign your proxy here."
        />
      ) : (
        <Text>Before you sign online, the board confirms that you own your lot. You only do this once.</Text>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput label="Your full name" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <MultiSelect
          label="Your lot"
          items={lots.map((l) => ({ value: l.address, label: l.address }))}
          value={claimed}
          onValueChange={setClaimed}
        />
      </div>
      <TextArea
        label="Anything the board should know"
        optional
        rows={2}
        maxLength={500}
        placeholder="I co-own this lot with my spouse"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div>
        <Button
          variant={member ? "secondary" : "primary"}
          disabled={!ready}
          feedback={{ loading: "Sending", success: member ? "Updated" : "Sent", error: "Not sent" }}
          onAction={() => (member ? updateRequest(member.id, name.trim(), claimed, note.trim()) : requestAccess(user, name.trim(), claimed, note.trim()))}
        >
          {member ? "Update request" : "Ask the board to confirm me"}
        </Button>
      </div>
    </Stack>
  )
}
