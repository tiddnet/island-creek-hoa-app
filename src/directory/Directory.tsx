import { useMemo, useState } from "react"
import type { User } from "firebase/auth"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { MenuButton } from "@/components/vita/menu-button"
import { MenuItem, MenuSeparator } from "@/components/vita/menu"
import { Copy, Launch } from "@/components/vita/icons"
import { Text } from "@/components/vita/text"
import { Link } from "@/components/vita/link"
import { Button, ButtonSet } from "@/components/vita/button"
import { TextInput, TextArea } from "@/components/vita/text-input"
import { Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalAction, ConfirmModal } from "@/components/vita/modal"
import { DataTable, type DataTableColumn } from "@/components/vita/data-table"
import { Search } from "@/components/vita/search"
import { HelperText } from "@/components/vita/helper-text"
import { InlineNotification, toast } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { useRoster, verifiedDate, type Lot } from "@/lib/meeting"
import { SiteNav } from "@/shared/SiteNav"
import { useSettings, calendarAddLinks } from "@/lib/settings"
import { useUser } from "@/lib/auth"
import { bridgeReady, shareCalendar, BridgeError } from "@/lib/bridge"
import { useContacts, saveContact, removeContact, type Contact } from "@/lib/contacts"
import { useMyMember } from "@/lib/members"
import { useAccess } from "@/shared/SiteGate"

type Row = Lot & { id: string; contacts: Contact[] }

const Wrap = ({ children }: { children: string }) => <span className="block whitespace-normal break-words">{children}</span>

/** One owner's shared contact info in the directory: name, then phone and email as links, then their note. */
function ContactCell({ contacts }: { contacts: Contact[] }) {
  if (contacts.length === 0) return <Text tone="muted">—</Text>
  return (
    <Stack gap="sm">
      {contacts.map((c) => (
        <Stack key={c.uid} gap="3xs">
          <Wrap>{c.name}</Wrap>
          {c.phone && <Link size="sm" href={`tel:${c.phone.replace(/[^0-9+]/g, "")}`}>{c.phone}</Link>}
          {c.email && <Link size="sm" href={`mailto:${c.email}`}>{c.email}</Link>}
          {c.note && <Text variant="footnote" tone="muted" className="whitespace-normal break-words">{c.note}</Text>}
        </Stack>
      ))}
    </Stack>
  )
}

const columns: DataTableColumn<Row>[] = [
  { key: "address", header: "Address", sortable: true, sortValue: (r) => r.order },
  // DataTable's phone card view truncates values with an ellipsis; a block that wraps keeps full names readable.
  { key: "owner", header: "Owner", sortable: true, cell: (r) => <Wrap>{r.owner}</Wrap> },
  { key: "house", header: "House", sortable: true, cell: (r) => <Wrap>{r.house || "—"}</Wrap>, sortValue: (r) => r.house ?? "" },
]
const contactColumn: DataTableColumn<Row> = { key: "contacts", header: "Contact info", cell: (r) => <ContactCell contacts={r.contacts} /> }

function formatDay(d: string) {
  const [y, m, day] = d.split("-").map(Number)
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}

export function Directory() {
  const { lots, error } = useRoster()
  const access = useAccess()
  // Board members and confirmed owners see the contact info owners shared; firestore.rules (contacts) says the same.
  const seesContacts = !!access && (access.board || access.owner)
  const { contacts } = useContacts(seesContacts)
  const [q, setQ] = useState("")

  const rows: Row[] = useMemo(() => {
    const all = (lots ?? []).map((l) => ({ ...l, id: l.address, contacts: (contacts ?? []).filter((c) => c.lots.includes(l.address)) }))
    const needle = q.trim().toLowerCase()
    const text = (r: Row) => [r.address, r.owner, r.house ?? "", ...r.contacts.flatMap((c) => [c.name, c.phone ?? "", c.email ?? ""])]
    return needle ? all.filter((r) => text(r).some((v) => v.toLowerCase().includes(needle))) : all
  }, [lots, contacts, q])

  const verified = lots ? verifiedDate(lots) : null

  return (
    <>
      <PageHeader
        title="Island Creek HOA"
        description="Island Creek Ct and Island Creek Dr, Avon NC. Listed north to south."
        actions={<SiteNav current="directory" />}
      />
      <Container className="py-5">
        <Stack gap="lg">
          {error ? (
            <InlineNotification kind="error" title="Can't load the directory." subtitle="Check your connection and reload the page." />
          ) : !lots ? (
            <InlineLoading description="Loading lots" />
          ) : (
            <>
              <AddCalendar />
              {access?.owner && <MyContact user={access.user} mine={contacts?.find((c) => c.uid === access.user.uid)} />}
              <HelperText>
                {verified
                  ? `Lot list verified against Dare County records on ${formatDay(verified)}.`
                  : "Lot list verification date not recorded."}
              </HelperText>
              <DataTable
                label="Lots"
                columns={seesContacts ? [...columns, contactColumn] : columns}
                rows={rows}
                toolbar={<Search label="Search lots" placeholder={seesContacts ? "Search address, owner, house or contact" : "Search address, owner or house"} value={q} onValueChange={setQ} />}
                emptyState={<Text tone="muted">{lots.length === 0 ? "No lots yet." : "No lots match that search."}</Text>}
              />
              <Text variant="footnote" tone="muted">
                Owner names come from Dare County's public tax parcel records. House is the short-term-rental name where the lot
                is listed with a property manager. It is blank where the lot is owner-occupied, self-managed, or not confidently matched.
              </Text>
            </>
          )}
        </Stack>
      </Container>
    </>
  )
}

/**
 * An owner's own contact info in the directory: share it, change it, or remove it. It's shown on the lots they're
 * linked to, to board members and confirmed owners only. It's removed when the county shows a new owner for one of
 * their lots, or when the board unlinks them (contacts.ts).
 */
function MyContact({ user, mine }: { user: User; mine: Contact | undefined }) {
  const { member } = useMyMember(user)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const lots = member?.lots ?? []
  if (lots.length === 0) return null
  const shared = mine ? [mine.phone, mine.email].filter(Boolean).join(" · ") || mine.note || mine.name : ""
  return (
    <Stack gap="sm">
      <Inline gap="md" wrap>
        <Text>{mine ? `You're sharing your contact info: ${shared}.` : "Share your phone or email with other owners, if you'd like."}</Text>
        {mine ? (
          <ButtonSet>
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit contact info</Button>
            <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(true)}>Remove</Button>
          </ButtonSet>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Share contact info</Button>
        )}
      </Inline>
      <Text variant="footnote" tone="muted">
        Only board members and confirmed owners see it, never vendors or rental companies. It's removed when county records
        show a new owner for your lot, or when you're no longer linked to it. You can share it again any time.
      </Text>
      <EditContact user={user} lots={lots} mine={mine} fallbackName={member?.name ?? ""} open={editing} onOpenChange={setEditing} />
      <ConfirmModal
        open={removing}
        onOpenChange={setRemoving}
        title="Remove your contact info?"
        description="Other owners won't see it in the directory anymore. You can share it again any time."
        confirmLabel="Remove contact info"
        danger
        onConfirm={async () => {
          await removeContact(user.uid)
          toast({ kind: "success", title: "Contact info removed" })
        }}
      />
    </Stack>
  )
}

function EditContact({ user, lots, mine, fallbackName, open, onOpenChange }: {
  user: User; lots: string[]; mine: Contact | undefined; fallbackName: string; open: boolean; onOpenChange: (o: boolean) => void
}) {
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [email, setEmail] = useState("")
  const [note, setNote] = useState("")
  const [wasOpen, setWasOpen] = useState(false)
  // Start from what they share now (or their name and login email) each time it opens.
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setName(mine?.name ?? fallbackName)
      setPhone(mine?.phone ?? "")
      setEmail(mine?.email ?? (mine ? "" : user.email ?? ""))
      setNote(mine?.note ?? "")
    }
  }
  const emailOk = !email.trim() || /^[^@ ]+@[^@ ]+\.[^@ ]+$/.test(email.trim())
  const ready = name.trim().length > 0 && emailOk && !!(phone.trim() || email.trim() || note.trim())
  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent>
        <ModalHeader
          title={mine ? "Edit your contact info" : "Share your contact info"}
          description={`Shown with ${lots.join(", ")} in the directory. Leave out anything you'd rather not share.`}
        />
        <ModalBody>
          <Stack gap="md">
            <TextInput label="Name" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextInput label="Phone" optional type="tel" autoComplete="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
              <TextInput
                label="Email"
                optional
                type="email"
                autoComplete="email"
                maxLength={200}
                value={email}
                invalid={!emailOk}
                invalidText="Enter an email address like name@example.com."
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <TextArea
              label="Note"
              optional
              rows={2}
              maxLength={300}
              placeholder="Text is best. Here most summers."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Stack>
        </ModalBody>
        <ModalFooter>
          <ModalAction
            disabled={!ready}
            shortcut="mod+s"
            onAction={async () => {
              await saveContact(user, lots, { name, phone, email, note })
              toast({ kind: "success", title: mine ? "Contact info saved" : "Contact info shared" })
            }}
          >
            {mine ? "Save contact info" : "Share contact info"}
          </ModalAction>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}

/**
 * Lets a member add the HOA calendar (owners' meetings) to their own calendar app. Shows once the board has pasted
 * the calendar's secret address in Board settings. Each app subscribes, so a changed meeting shows up by itself.
 */
function AddCalendar() {
  const { settings } = useSettings()
  const user = useUser()
  const feed = settings?.calendarFeed
  if (!feed) return null
  const links = calendarAddLinks(feed)
  const open = (url: string) => window.open(url, "_blank", "noopener")
  // Google Calendar needs the calendar shared with the member's Google account. The tab opens now, while the click
  // still counts, so the browser doesn't block it, and goes to Google once the calendar is shared.
  const google = async () => {
    if (!user) return
    const tab = window.open("", "_blank")
    if (tab) tab.opener = null
    try {
      const r = await shareCalendar(user)
      if (tab) tab.location.href = r.calendarUrl
      else location.assign(r.calendarUrl)
      toast({ kind: "success", title: "HOA calendar shared with you", subtitle: `In Google Calendar, signed in as ${r.email}, choose Add calendar.` })
    } catch (e) {
      tab?.close()
      // The bridge's reason (a setup step, or Google's answer) tells the board what to fix.
      toast({ kind: "error", title: "Couldn't share the calendar", subtitle: e instanceof BridgeError ? e.message : "Check your connection and try again." })
    }
  }
  const copy = () =>
    navigator.clipboard.writeText(feed).then(
      () => toast({ kind: "success", title: "Calendar address copied", subtitle: "Paste it where your calendar app asks to subscribe by URL." }),
      () => toast({ kind: "error", title: "Couldn't copy the address", subtitle: "Try again, or use one of the other options." }),
    )
  return (
    <Stack gap="sm">
      <Inline gap="md" wrap>
        <Text>Owners' meetings on your own calendar, updated when the board changes them.</Text>
        <MenuButton label="Add HOA calendar">
          {bridgeReady && user && <MenuItem icon={Launch} onSelect={() => void google()}>Google Calendar</MenuItem>}
          <MenuItem icon={Launch} onSelect={() => location.assign(links.apple)}>Apple Calendar</MenuItem>
          <MenuItem icon={Launch} onSelect={() => open(links.outlook)}>Outlook.com</MenuItem>
          <MenuItem icon={Launch} onSelect={() => open(links.outlookWork)}>Outlook for work or school</MenuItem>
          <MenuSeparator />
          <MenuItem icon={Copy} onSelect={() => void copy()}>Copy calendar address</MenuItem>
        </MenuButton>
      </Inline>
      <Text variant="footnote" tone="muted">
        Google Calendar: the calendar is shared with the email you log in here with{user?.email ? ` (${user.email})` : ""}, so
        sign in to Google with that account. The calendar address is for Island Creek owners. Please don't share it.
      </Text>
    </Stack>
  )
}
