import { useState } from "react"
import type { User } from "firebase/auth"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Button, ButtonSet } from "@/components/vita/button"
import { TextInput } from "@/components/vita/text-input"
import { MultiSelect } from "@/components/vita/dropdown"
import { Toggle } from "@/components/vita/toggle"
import { Checkbox } from "@/components/vita/checkbox"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/vita/tabs"
import { ContainedList, ContainedListItem } from "@/components/vita/contained-list"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { EmptyState } from "@/components/vita/empty-state"
import { InlineNotification, toast } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalAction, ConfirmModal } from "@/components/vita/modal"
import { usePhone } from "@/components/vita/hooks/use-media"
import { User as UserIcon, UserAdmin, UserFollow, Enterprise, Home, Tools, Building, Swim } from "@/components/vita/icons"
import { Group, Handshake, Collaboration } from "@/components/vita/pictograms"
import { SiteNav } from "@/shared/SiteNav"
import { BoardGate } from "@/shared/BoardGate"
import { useAccess } from "@/shared/SiteGate"
import { useRoster, type Lot } from "@/lib/meeting"
import { useProjects, emailKey } from "@/lib/projects"
import {
  useMembers, useBoardMembers, useManagers, useVisits, useStanding, useVendors, linkLots, decline, blockVendor, unblock, addBoardMember, removeBoardMember,
  addManager, removeManager, useMaintenance, addMaintenance, removeMaintenance, useRentalCompanies, addRentalCompany, removeRentalCompany, setPastDue,
  useCoveMembers, addCoveMember, markCoveDues, removeCoveMember, markAllCoveDuesDue,
  type Member, type Vendor, type BoardMember,
} from "@/lib/members"

const day = (m: { toDate(): Date } | undefined) => m?.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric" })
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`)

/**
 * Who can log in and what they can do, so nobody needs the Firebase Console. The board sees every tab; the
 * property manager sees Lots, to mark lots past due, and Spencer's Cove, to keep its pool and marina members' dues.
 */
export function Members() {
  return (
    <>
      <PageHeader title="Members" description="Link owners to their lots, and manage vendors and the board." actions={<SiteNav current="members" />} />
      <Container className="py-5">
        <BoardGate what="members" staff>{(user) => <MembersBody user={user} />}</BoardGate>
      </Container>
    </>
  )
}

function MembersBody({ user }: { user: User }) {
  const { members, error } = useMembers()
  const { lots, error: rosterError } = useRoster()
  const board = !!useAccess()?.board
  const asked = new URLSearchParams(location.search).get("tab")
  const [tab, setTab] = useState(board ? asked ?? "requests" : asked === "cove" ? "cove" : "lots")

  if (error === "denied") return <RulesNotPublished />
  if (error || rosterError) return <InlineNotification kind="error" title="Can't load members." subtitle="Check your connection and reload the page." />
  if (!members || !lots) return <InlineLoading description="Loading members" />

  const pending = members.filter((m) => !m.status && !m.kind)
  const changeTab = (t: string) => {
    setTab(t)
    const params = new URLSearchParams(location.search)
    params.set("tab", t)
    history.replaceState(null, "", `${location.pathname}?${params}`)
  }

  return (
    <Tabs value={tab} onValueChange={changeTab}>
      <Stack gap="lg">
        {board ? (
          <TabsList aria-label="Members">
            <TabsTrigger value="requests">Requests{pending.length ? ` (${pending.length})` : ""}</TabsTrigger>
            <TabsTrigger value="owners">Owners</TabsTrigger>
            <TabsTrigger value="lots">Lots</TabsTrigger>
            <TabsTrigger value="cove">Spencer's Cove</TabsTrigger>
            <TabsTrigger value="vendors">Vendors</TabsTrigger>
            <TabsTrigger value="board">Board</TabsTrigger>
            <TabsTrigger value="seen">Last seen</TabsTrigger>
          </TabsList>
        ) : (
          <TabsList aria-label="Members">
            <TabsTrigger value="lots">Lots</TabsTrigger>
            <TabsTrigger value="cove">Spencer's Cove</TabsTrigger>
          </TabsList>
        )}
        <TabsContent value="requests"><Requests user={user} members={members} lots={lots} /></TabsContent>
        <TabsContent value="owners"><Owners user={user} members={members} lots={lots} /></TabsContent>
        <TabsContent value="lots"><Lots user={user} members={members} lots={lots} /></TabsContent>
        <TabsContent value="cove"><CoveMembers user={user} /></TabsContent>
        <TabsContent value="vendors"><Vendors user={user} members={members} /></TabsContent>
        <TabsContent value="board"><Board user={user} /></TabsContent>
        {board && <TabsContent value="seen"><LastSeen members={members} /></TabsContent>}
      </Stack>
    </Tabs>
  )
}

/**
 * You're logged in and on the board (BoardGate checked), yet the rules refused the read: the live rules predate
 * the Members page. Says exactly what to do, since only someone with Firebase Console access can fix it.
 */
function RulesNotPublished() {
  return (
    <InlineNotification
      kind="warning"
      title="The Firestore rules need updating."
      subtitle="You're logged in as a board member, but the rules published in Firebase are older than this page. In the Firebase Console, open Firestore Database, then Rules, paste in the latest firestore.rules from the repository, and select Publish. Then reload this page."
    />
  )
}

/** People who logged in on the Proxies page and asked to be linked to their lot. */
function Requests({ user, members, lots }: { user: User; members: Member[]; lots: Lot[] }) {
  const [linking, setLinking] = useState<Member | null>(null)
  const pending = members.filter((m) => !m.status && !m.kind).sort((a, b) => (a.requestedAt?.toMillis() ?? 0) - (b.requestedAt?.toMillis() ?? 0))
  const declined = members.filter((m) => m.status === "declined")

  const item = (m: Member) => (
    <ContainedListItem
      key={m.id}
      icon={UserIcon}
      subtitle={[
        m.email,
        m.lotsClaimed?.length ? `Says they own ${list(m.lotsClaimed)}` : "Didn't name a lot",
        m.note,
        m.status === "declined" ? `Declined ${day(m.decidedAt)}` : m.requestedAt && `Asked ${day(m.requestedAt)}`,
      ].filter(Boolean).join(" · ")}
      action={
        <ButtonSet>
          <Button size="sm" variant="secondary" onClick={() => setLinking(m)}>Confirm owner</Button>
          {m.status !== "declined" && (
            <Button size="sm" variant="danger-ghost" feedback={{ loading: "Declining", error: "Not declined" }} onAction={async () => { await decline(user, m.id); toast({ kind: "success", title: `Declined ${m.name}` }) }}>
              Decline
            </Button>
          )}
        </ButtonSet>
      }
    >
      {m.name}
    </ContainedListItem>
  )

  return (
    <Stack gap="lg">
      {pending.length === 0 ? (
        <EmptyState
          pictogram={Group}
          title="No requests waiting"
          description="When an owner logs in on the Proxies page and asks to be linked to their lot, they appear here for you to confirm."
        />
      ) : (
        <ContainedList label="Waiting for the board">{pending.map(item)}</ContainedList>
      )}
      {declined.length > 0 && <ContainedList label="Declined" kind="disclosed">{declined.map(item)}</ContainedList>}
      <Text tone="muted">
        A login proves an email address, not ownership. Check the name against the lot's owner before you confirm. Once confirmed, an owner's electronic proxies count without a separate check.
      </Text>
      <LinkLots user={user} member={linking} lots={lots} onClose={() => setLinking(null)} />
    </Stack>
  )
}

function LinkLots({ user, member, lots, onClose }: { user: User; member: Member | null; lots: Lot[]; onClose: () => void }) {
  const [chosen, setChosen] = useState<string[]>([])
  const [forId, setForId] = useState<string | null>(null)
  // Start from the lots they named (or are linked to) each time the dialog opens for someone new.
  if (member && forId !== member.id) {
    setForId(member.id)
    setChosen(member.lots?.length ? member.lots : (member.lotsClaimed ?? []).filter((l) => lots.some((x) => x.address === l)))
  }
  const owners = chosen.map((a) => lots.find((l) => l.address === a)?.owner).filter(Boolean) as string[]
  return (
    <Modal open={member !== null} onOpenChange={(o) => { if (!o) { onClose(); setForId(null) } }}>
      <ModalContent>
        <ModalHeader
          title={member?.status === "approved" ? `Change ${member.name}'s lots` : `Confirm ${member?.name ?? ""} as an owner`}
          description={member ? `${member.email}${member.note ? ` · ${member.note}` : ""}` : undefined}
        />
        <ModalBody>
          <Stack gap="md">
            <MultiSelect
              label="Lots they own"
              items={lots.map((l) => ({ value: l.address, label: l.address, description: l.owner }))}
              value={chosen}
              onValueChange={setChosen}
            />
            {owners.length > 0 && <Text tone="muted">On the roster: {list(owners)}.</Text>}
            <Text variant="footnote" tone="muted">Each lot has one vote, however many logins are linked to it. Co-owners name one of them to vote (Declaration, Article 5).</Text>
          </Stack>
        </ModalBody>
        <ModalFooter>
          <ModalAction
            disabled={chosen.length === 0 || chosen.length > 4}
            onAction={async () => {
              await linkLots(user, member!.id, chosen)
              toast({ kind: "success", title: `${member!.name} linked to ${list(chosen)}` })
            }}
          >
            {member?.status === "approved" ? "Save lots" : "Confirm owner"}
          </ModalAction>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}

/** Confirmed owners and their lots. */
function Owners({ user, members, lots }: { user: User; members: Member[]; lots: Lot[] }) {
  const [changing, setChanging] = useState<Member | null>(null)
  const [unlinking, setUnlinking] = useState<Member | null>(null)
  const owners = members.filter((m) => m.status === "approved").sort((a, b) => a.name.localeCompare(b.name))
  return (
    <Stack gap="lg">
      {owners.length === 0 ? (
        <EmptyState pictogram={Handshake} title="No confirmed owners yet" description="Owners you confirm on the Requests tab appear here with their lots." />
      ) : (
        <ContainedList label="Confirmed owners">
          {owners.map((m) => (
            <ContainedListItem
              key={m.id}
              icon={UserFollow}
              tone="success"
              subtitle={[m.email, list(m.lots ?? []), `Confirmed ${day(m.decidedAt)} by ${m.decidedBy}`].join(" · ")}
              action={
                <ButtonSet>
                  <Button size="sm" variant="secondary" onClick={() => setChanging(m)}>Change lots</Button>
                  <Button size="sm" variant="danger-ghost" onClick={() => setUnlinking(m)}>Unlink</Button>
                </ButtonSet>
              }
            >
              {m.name}
            </ContainedListItem>
          ))}
        </ContainedList>
      )}
      <LinkLots user={user} member={changing} lots={lots} onClose={() => setChanging(null)} />
      <ConfirmModal
        open={unlinking !== null}
        onOpenChange={(o) => !o && setUnlinking(null)}
        title={`Unlink ${unlinking?.name ?? ""}?`}
        description="Do this when they sell the lot. If it only moved into or out of their own LLC or trust, keep them linked. They can't file electronic proxies until you confirm them again, and any contact info they shared in the directory is removed. Proxies already filed stay filed."
        confirmLabel="Unlink owner"
        danger
        onConfirm={() => unlinking && decline(user, unlinking.id)}
      />
    </Stack>
  )
}

/** Every lot, who's linked to it, and whether its assessments are over 30 days past due (bylaws 3.1.6). */
function Lots({ user, members, lots }: { user: User; members: Member[]; lots: Lot[] }) {
  const { standing, error } = useStanding(true)
  if (error === "denied") return <RulesNotPublished />
  if (error) return <InlineNotification kind="error" title="Can't load lot standing." subtitle="Check your connection and reload the page." />
  if (!standing) return <InlineLoading description="Loading lots" />
  const pastDue = lots.filter((l) => standing[l.address]?.pastDue).length
  return (
    <Stack gap="lg">
      <ContainedList label={pastDue ? `Lots: ${pastDue} can't vote` : "Lots"}>
        {lots.map((l) => {
          const linked = members.filter((m) => m.status === "approved" && m.lots?.includes(l.address)).map((m) => m.name)
          const s = standing[l.address]
          return (
            <ContainedListItem
              key={l.address}
              icon={Home}
              tone={s?.pastDue ? "warning" : "neutral"}
              subtitle={[
                `Owner on roster: ${l.owner}`,
                linked.length ? `Linked: ${list(linked)}` : "No one linked",
                s?.updatedBy && `Standing set by ${s.updatedBy} ${day(s.updatedAt)}`,
              ].filter(Boolean).join(" · ")}
              action={
                <Toggle
                  size="sm"
                  label="Over 30 days past due"
                  stateText={{ on: "Yes", off: "No" }}
                  checked={!!s?.pastDue}
                  onCheckedChange={(v) => setPastDue(user, l.address, v)}
                />
              }
            >
              {l.address}
            </ContainedListItem>
          )
        })}
      </ContainedList>
      <Text tone="muted">
        Bylaws 3.1.6: an owner more than 30 days behind on assessments can't vote. While a lot is marked, its owners can't file a proxy, and the roll call won't take its vote. Only board members, the property manager and the lot's own linked owners can see this.
      </Text>
    </Stack>
  )
}

/**
 * Spencer's Cove, the neighboring community, has pool and marina members. The property manager (or the board) lists
 * them by email and marks whether their dues are up to date; while they are, they can log in and see the code.
 */
function CoveMembers({ user }: { user: User }) {
  const phone = usePhone()
  const { coveMembers, error } = useCoveMembers()
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [address, setAddress] = useState("")
  const [paid, setPaid] = useState(true)
  const [removing, setRemoving] = useState<string | null>(null)
  const [newYear, setNewYear] = useState(false)

  if (error === "denied") return <RulesNotPublished />
  if (error) return <InlineNotification kind="error" title="Can't load Spencer's Cove members." subtitle="Check your connection and reload the page." />
  if (!coveMembers) return <InlineLoading description="Loading Spencer's Cove members" />

  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
  const already = coveMembers.some((m) => m.email === emailKey(email))
  const current = coveMembers.filter((m) => m.upToDate)
  const removingWho = coveMembers.find((m) => m.email === removing)

  return (
    <Stack gap="lg">
      {coveMembers.length === 0 ? (
        <EmptyState
          size="sm"
          pictogram={Group}
          title="No Spencer's Cove members yet"
          description="Add each Spencer's Cove pool and marina member's email. While their dues are marked up to date, they can log in and see the code."
        />
      ) : (
        <ContainedList
          label={`Spencer's Cove members: ${current.length} of ${coveMembers.length} up to date`}
          action={current.length > 0 ? <Button size="sm" variant="ghost" onClick={() => setNewYear(true)}>Start a new dues year</Button> : undefined}
        >
          {coveMembers.map((m) => (
            <ContainedListItem
              key={m.email}
              icon={Swim}
              tone={m.upToDate ? "neutral" : "warning"}
              subtitle={[
                m.name && m.email,
                m.address,
                m.markedBy && `${m.upToDate ? "Marked up to date" : "Marked not up to date"} by ${m.markedBy} ${day(m.markedAt)}`,
              ].filter(Boolean).join(" · ")}
              action={
                <Inline gap="md" wrap>
                  <Toggle
                    size="sm"
                    label="Dues up to date"
                    stateText={{ on: "Yes", off: "No" }}
                    checked={m.upToDate}
                    onCheckedChange={(v) => markCoveDues(user, m.email, v)}
                  />
                  <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(m.email)}>Remove</Button>
                </Inline>
              }
            >
              {m.name || m.email}
            </ContainedListItem>
          ))}
        </ContainedList>
      )}
      <Stack gap="md">
        <Heading level={2}>Add a Spencer's Cove member</Heading>
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!valid || already) return
            await addCoveMember(user, email, name.trim(), address.trim(), paid)
            toast({ kind: "success", title: `${name.trim() || emailKey(email)} added to Spencer's Cove members` })
            setEmail("")
            setName("")
            setAddress("")
            setPaid(true)
          }}
        >
          <TextInput className="w-full sm:flex-1" label="Name" optional maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          <TextInput className="w-full sm:flex-1" label="Address" optional maxLength={120} value={address} onChange={(e) => setAddress(e.target.value)} />
          <TextInput
            className="w-full sm:flex-1"
            label="Email"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" variant="secondary" size={phone ? "xl" : "md"} fullWidth={phone} disabled={!valid || already}>Add member</Button>
        </form>
        <Checkbox label="Dues are up to date" checked={paid} onCheckedChange={(c) => setPaid(c === true)} />
        {already && <Text tone="muted">{`${emailKey(email)} is already a Spencer's Cove member.`}</Text>}
        <Text tone="muted">
          They log in with this email and see only the pool and marina code: the code now and the ones coming up. Turn off Dues up to date when someone falls behind, and they stop seeing it right away. Only board members and the property manager see this list.
        </Text>
      </Stack>
      <ConfirmModal
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove Spencer's Cove member?"
        description={`${removingWho?.name || removing || ""} can't see the pool and marina code anymore.`}
        confirmLabel="Remove member"
        danger
        onConfirm={() => removing && removeCoveMember(removing)}
      />
      <ConfirmModal
        open={newYear}
        onOpenChange={setNewYear}
        title="Start a new dues year?"
        description={`All ${current.length} members marked up to date are marked not up to date, and stop seeing the code until you mark each one again as they pay.`}
        confirmLabel="Mark everyone not up to date"
        danger
        onConfirm={async () => {
          await markAllCoveDuesDue(user, current.map((m) => m.email))
          toast({ kind: "success", title: "Everyone marked not up to date" })
        }}
      />
    </Stack>
  )
}

/** Vendors who have sent a bid, and blocking one from bidding. */
function Vendors({ user, members }: { user: User; members: Member[] }) {
  const { projects } = useProjects(true)
  const titles = Object.fromEntries((projects ?? []).map((p) => [p.id, p.title]))
  const { vendors, error } = useVendors(titles)
  const [blocking, setBlocking] = useState<Vendor | null>(null)
  const byId = Object.fromEntries(members.map((m) => [m.id, m]))

  if (error === "denied") return <RulesNotPublished />
  if (error) return <InlineNotification kind="error" title="Can't load vendors." subtitle="Check your connection and reload the page." />
  if (!vendors) return <InlineLoading description="Loading vendors" />

  return (
    <Stack gap="lg">
      {vendors.length === 0 ? (
        <EmptyState pictogram={Collaboration} title="No vendors yet" description="Vendors appear here once they send a bid from a project's bid page." />
      ) : (
        <ContainedList label="Vendors who have bid">
          {vendors.map((v) => {
            const m = byId[v.uid]
            const blocked = m?.status === "blocked"
            return (
              <ContainedListItem
                key={v.uid}
                icon={Enterprise}
                tone={blocked ? "neutral" : undefined}
                subtitle={[v.contactName, v.email, v.phone, v.insured ? "Insured" : "Not insured", `Bid on ${list(v.projects)}`].filter(Boolean).join(" · ")}
                action={
                  blocked ? (
                    <ButtonSet>
                      <StatusIndicator kind="undefined" size="sm">Blocked</StatusIndicator>
                      <Button size="sm" variant="ghost" feedback={{ loading: "Unblocking", error: "Not unblocked" }} onAction={() => unblock(m)}>Unblock</Button>
                    </ButtonSet>
                  ) : (
                    <Button size="sm" variant="danger-ghost" onClick={() => setBlocking(v)}>Block</Button>
                  )
                }
              >
                {v.company}
              </ContainedListItem>
            )
          })}
        </ContainedList>
      )}
      <Text tone="muted">Any vendor with a bid page link can log in and bid. Their bids are sealed: only board members and the property manager can read them.</Text>
      <ConfirmModal
        open={blocking !== null}
        onOpenChange={(o) => !o && setBlocking(null)}
        title={`Block ${blocking?.company ?? ""}?`}
        description="They can't send or change a bid on any project. Bids they already sent stay, so you can still compare them."
        confirmLabel="Block vendor"
        danger
        onConfirm={() => blocking && blockVendor(user, blocking, byId[blocking.uid])}
      />
    </Stack>
  )
}

/** Who runs the HOA: board members and the property manager. Also maintenance and rental companies, who see only the pool code. */
function Board({ user }: { user: User }) {
  const { board, error } = useBoardMembers()
  const { managers, error: managerError } = useManagers()
  const { maintenance, error: maintenanceError } = useMaintenance()
  const { rentalCompanies, error: rentalError } = useRentalCompanies()
  return (
    <Stack gap="xl">
      <People
        user={user}
        people={board}
        error={!!error}
        icon={UserAdmin}
        label="Board members"
        addTitle="Add a board member"
        addLabel="Add board member"
        added={(who) => `${who} added to the board`}
        already={(who) => `${who} is already on the board.`}
        helper="They log in with this email. Board members see projects, bids, members and board settings, and record paper proxies. You can't remove yourself, so the board always has someone who can add members."
        removeTitle="Remove from the board?"
        removeDescription={(who) => `${who} loses access to projects, bids, members and board settings right away.`}
        removeLabel="Remove board member"
        add={addBoardMember}
        remove={removeBoardMember}
      />
      <People
        user={user}
        people={managers}
        error={!!managerError}
        icon={UserFollow}
        label="Property manager"
        addTitle="Add a property manager"
        addLabel="Add property manager"
        added={(who) => `${who} added as property manager`}
        already={(who) => `${who} is already a property manager.`}
        helper="They log in with this email. A property manager sees and makes projects, records and edits bids, marks lots past due, and uses the Library. They don't vote or count toward quorum, and can't approve owners, change board settings or propose awards."
        removeTitle="Remove property manager?"
        removeDescription={(who) => `${who} loses access to projects, bids, lot standing and the Library right away.`}
        removeLabel="Remove property manager"
        add={addManager}
        remove={removeManager}
        emptyTitle="No property manager"
        emptyDescription="Add your property manager's email so they can help with projects, bids and assessments."
      />
      <People
        user={user}
        people={maintenance}
        error={!!maintenanceError}
        icon={Tools}
        label="Maintenance"
        addTitle="Add maintenance"
        addLabel="Add maintenance"
        added={(who) => `${who} added to maintenance`}
        already={(who) => `${who} is already in maintenance.`}
        helper="They log in with this email and see only the pool and marina code. They change it, mark when it's set at the gates, and see the change log."
        removeTitle="Remove from maintenance?"
        removeDescription={(who) => `${who} can't see or change the pool and marina code anymore.`}
        removeLabel="Remove from maintenance"
        add={addMaintenance}
        remove={removeMaintenance}
        emptyTitle="No maintenance yet"
        emptyDescription="Add the people who change the pool and marina code, so each change is logged."
      />
      <People
        user={user}
        people={rentalCompanies}
        error={!!rentalError}
        icon={Building}
        label="Rental companies"
        addTitle="Add a rental company"
        addLabel="Add rental company"
        added={(who) => `${who} added as a rental company`}
        already={(who) => `${who} is already a rental company.`}
        helper="For the property management companies (PMCs) that rent out owners' houses. They log in with this email and see only the pool and marina code: the code now and the ones coming up. Use the company name as the name."
        removeTitle="Remove rental company?"
        removeDescription={(who) => `${who} can't see the pool and marina code anymore.`}
        removeLabel="Remove rental company"
        add={addRentalCompany}
        remove={removeRentalCompany}
        emptyTitle="No rental companies yet"
        emptyDescription="Add each rental company's email so their guests get the right code."
      />
    </Stack>
  )
}

/** A list of people by email, with add and remove. You can't remove yourself. */
function People(p: {
  user: User
  people: BoardMember[] | undefined
  error: boolean
  icon: typeof UserAdmin
  label: string
  addTitle: string
  addLabel: string
  added: (who: string) => string
  already: (who: string) => string
  helper: string
  removeTitle: string
  removeDescription: (who: string) => string
  removeLabel: string
  add: (by: User, email: string, name: string) => Promise<void>
  remove: (email: string) => Promise<void>
  emptyTitle?: string
  emptyDescription?: string
}) {
  const phone = usePhone()
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [removing, setRemoving] = useState<string | null>(null)
  const me = emailKey(p.user.email ?? "")

  if (p.error) return <InlineNotification kind="error" title={`Can't load ${p.label.toLowerCase()}.`} subtitle="Check your connection and reload the page." />
  if (!p.people) return <InlineLoading description={`Loading ${p.label.toLowerCase()}`} />

  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
  const already = p.people.some((b) => b.email === emailKey(email))

  return (
    <Stack gap="lg">
      {p.people.length === 0 && p.emptyTitle ? (
        <EmptyState size="sm" pictogram={Group} title={p.emptyTitle} description={p.emptyDescription} />
      ) : (
        <ContainedList label={p.label}>
          {p.people.map((b) => (
            <ContainedListItem
              key={b.email}
              icon={p.icon}
              subtitle={[b.name && b.email, b.addedBy ? `Added by ${b.addedBy} ${day(b.addedAt)}` : "Added in the Firebase Console"].filter(Boolean).join(" · ")}
              action={b.email === me ? <Text tone="muted">You</Text> : <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(b.email)}>Remove</Button>}
            >
              {b.name || b.email}
            </ContainedListItem>
          ))}
        </ContainedList>
      )}
      <Stack gap="md">
        <Heading level={2}>{p.addTitle}</Heading>
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!valid || already) return
            await p.add(p.user, email, name.trim())
            toast({ kind: "success", title: p.added(name.trim() || emailKey(email)) })
            setEmail("")
            setName("")
          }}
        >
          <TextInput className="w-full sm:flex-1" label="Name" optional maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          <TextInput
            className="w-full sm:flex-1"
            label="Email"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" variant="secondary" size={phone ? "xl" : "md"} fullWidth={phone} disabled={!valid || already}>{p.addLabel}</Button>
        </form>
        {already && <Text tone="muted">{p.already(emailKey(email))}</Text>}
        <Text tone="muted">{p.helper}</Text>
      </Stack>
      <ConfirmModal
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={p.removeTitle}
        description={p.removeDescription(removing ?? "")}
        confirmLabel={p.removeLabel}
        danger
        onConfirm={() => removing && p.remove(removing)}
      />
    </Stack>
  )
}

const seenAt = (d: Date) => {
  const days = Math.floor((Date.now() - d.getTime()) / 864e5)
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  if (days < 1 && new Date().getDate() === d.getDate()) return `Today, ${time}`
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(days > 300 && { year: "numeric" }) })}, ${time}`
}

/** Board only: when each person last opened the site. Counted once per browser session. */
function LastSeen({ members }: { members: Member[] }) {
  const { visits, error } = useVisits()
  if (error === "denied") return <RulesNotPublished />
  if (error) return <InlineNotification kind="error" title="Can't load visits." subtitle="Check your connection and reload the page." />
  if (!visits) return <InlineLoading description="Loading visits" />
  const names = Object.fromEntries(members.filter((m) => m.email).map((m) => [emailKey(m.email!), m.name]))
  return (
    <Stack gap="lg">
      {visits.length === 0 ? (
        <EmptyState pictogram={Group} title="No visits yet" description="Each time someone opens the site, their visit shows here." />
      ) : (
        <ContainedList label="Last seen">
          {visits.map((v) => (
            <ContainedListItem key={v.email} icon={UserIcon} subtitle={names[v.email] ? v.email : undefined} action={<Text tone="muted">{v.lastSeen ? seenAt(v.lastSeen.toDate()) : "—"}</Text>}>
              {names[v.email] || v.email}
            </ContainedListItem>
          ))}
        </ContainedList>
      )}
      <Text tone="muted">When each person last opened the site, counted once per visit. Vendors on a bid page aren't counted. Only board members can see this.</Text>
    </Stack>
  )
}
