import { useState } from "react"
import type { User } from "firebase/auth"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack } from "@/components/vita/layout"
import { Text } from "@/components/vita/text"
import { Button, ButtonSet } from "@/components/vita/button"
import { Link } from "@/components/vita/link"
import { TextInput } from "@/components/vita/text-input"
import { Select, SelectOption } from "@/components/vita/select"
import { ContainedList, ContainedListItem } from "@/components/vita/contained-list"
import { EmptyState } from "@/components/vita/empty-state"
import { InlineNotification, toast } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalAction, ConfirmModal } from "@/components/vita/modal"
import { Add, Edit, Phone } from "@/components/vita/icons"
import { Telephone } from "@/components/vita/pictograms"
import { SiteNav } from "@/shared/SiteNav"
import { useAccess } from "@/shared/SiteGate"
import { bridgeReady } from "@/lib/bridge"
import {
  useContractors, saveContractor, removeContractor, byCategory, telHref, CATEGORIES, type Contractor, type ContractorDraft,
} from "@/lib/contractors"

/**
 * Who to call for the community's septic, landscaping, wells, pool, marina, ramps, roads and bridge. Owners, the
 * board, the property manager, maintenance and rental companies see every number; board members and the property
 * manager keep the list. The list lives in the HOA Google account (lib/contractors.ts).
 */
export function Contractors() {
  return (
    <>
      <PageHeader
        title="Contractors"
        description="Who to call for the septic system, landscaping, wells, pool, marina, ramps, roads and the bridge."
        actions={<SiteNav current="contractors" />}
      />
      <Container className="py-5">
        <ContractorsBody />
      </Container>
    </>
  )
}

const OTHER = "other"

function ContractorsBody() {
  const access = useAccess()
  const { contractors, error, reload } = useContractors(access?.user)
  const [editing, setEditing] = useState<ContractorDraft | null>(null)
  const [removing, setRemoving] = useState<Contractor | null>(null)

  if (!access) return <InlineLoading description="Checking login" />
  if (!bridgeReady || error?.code === "not-set-up" || error?.code === "bad-request") {
    return (
      <InlineNotification
        kind="warning"
        title="The HOA Google account needs updating."
        subtitle={access.staff
          ? "The contractor list is kept in the HOA Google account. Paste the latest Code.gs and appsscript.json into the Apps Script project, run setup, and deploy a new version (apps-script/README.md)."
          : "The contractor list isn't set up yet. The board is on it."}
      />
    )
  }
  if (error) return <InlineNotification kind="error" title="Can't load the contractors." subtitle="Check your connection and reload the page." />
  if (!contractors) return <InlineLoading description="Loading contractors" />

  const user = access.user
  const staff = access.staff
  const groups = byCategory(contractors)
  const blank = (category: string): ContractorDraft => ({ category, company: "", contact: "", phone: "", email: "", notes: "" })

  return (
    <Stack gap="md">
      {contractors.length === 0 && !staff ? (
        <EmptyState
          pictogram={Telephone}
          title="No contractors listed yet"
          description="The board adds each contractor's phone number here. Until then, ask a board member who to call."
        />
      ) : (
        <ContainedList
          label="Contractors"
          action={staff ? <Button variant="secondary" icon={Add} onClick={() => setEditing(blank(""))}>Add contractor</Button> : undefined}
        >
          {groups.flatMap(({ category, contractors: list }) =>
            list.length === 0
              ? [
                  <ContainedListItem
                    key={category}
                    icon={Phone}
                    subtitle={staff ? "No contractor listed yet" : "No contractor listed yet. Ask a board member."}
                    action={staff ? <Button size="sm" variant="ghost" icon={Add} onClick={() => setEditing(blank(category))}>Add</Button> : undefined}
                  >
                    {category}
                  </ContainedListItem>,
                ]
              : list.map((c) => (
                  <ContainedListItem
                    key={c.id}
                    icon={Phone}
                    subtitle={[c.company, c.contact, c.notes].filter(Boolean).join(" · ")}
                    action={
                      <ButtonSet>
                        {c.phone && <Button size="sm" variant="secondary" asChild><Link href={telHref(c.phone)}>{c.phone}</Link></Button>}
                        {c.email && <Button size="sm" variant="ghost" asChild><Link href={`mailto:${c.email}`}>Email</Link></Button>}
                        {staff && <Button size="sm" variant="ghost" icon={Edit} onClick={() => setEditing(c)}>Edit</Button>}
                        {staff && <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(c)}>Remove</Button>}
                      </ButtonSet>
                    }
                  >
                    {c.category}
                  </ContainedListItem>
                )),
          )}
        </ContainedList>
      )}
      {staff && (
        <Text tone="muted">
          Owners, maintenance and rental companies see these numbers. The list is kept in the HOA Google account, in the
          Contractor contacts sheet in the library folder, where you can also edit it.
        </Text>
      )}

      {staff && (
        <>
          <ContractorModal user={user} editing={editing} onClose={() => setEditing(null)} onSaved={reload} />
          <ConfirmModal
            open={removing !== null}
            onOpenChange={(o) => !o && setRemoving(null)}
            title={removing ? `Remove ${removing.company || removing.contact}?` : "Remove contractor?"}
            description="Owners, maintenance and rental companies won't see their number anymore."
            confirmLabel="Remove contractor"
            danger
            onConfirm={async () => {
              if (!removing) return
              await removeContractor(removing.id, user)
              reload()
            }}
          />
        </>
      )}
    </Stack>
  )
}

function ContractorModal({ user, editing, onClose, onSaved }: {
  user: User
  editing: ContractorDraft | null
  onClose: () => void
  onSaved: () => void
}) {
  return (
    <Modal open={editing !== null} onOpenChange={(o) => !o && onClose()}>
      <ModalContent>
        {editing !== null && <ContractorForm key={editing.id ?? `new-${editing.category}`} user={user} existing={editing} onSaved={onSaved} />}
      </ModalContent>
    </Modal>
  )
}

function ContractorForm({ user, existing, onSaved }: { user: User; existing: ContractorDraft; onSaved: () => void }) {
  const known = (CATEGORIES as readonly string[]).includes(existing.category)
  const [choice, setChoice] = useState(known ? existing.category : existing.category ? OTHER : "")
  const [otherCategory, setOtherCategory] = useState(known ? "" : existing.category)
  const [company, setCompany] = useState(existing.company)
  const [contact, setContact] = useState(existing.contact)
  const [phone, setPhone] = useState(existing.phone)
  const [email, setEmail] = useState(existing.email)
  const [notes, setNotes] = useState(existing.notes)
  const category = (choice === OTHER ? otherCategory : choice).trim()
  const emailOk = email.trim() === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
  const ready = !!category && !!(company.trim() || contact.trim()) && !!phone.trim() && emailOk
  return (
    <>
      <ModalHeader
        title={existing.id ? `Edit ${existing.company || existing.contact}` : "Add a contractor"}
        description="Owners, maintenance and rental companies see it as soon as you save."
      />
      <ModalBody>
        <Stack gap="md">
          <Select label="What they do" value={choice} onValueChange={setChoice}>
            {CATEGORIES.map((c) => <SelectOption key={c} value={c}>{c}</SelectOption>)}
            <SelectOption value={OTHER}>Something else</SelectOption>
          </Select>
          {choice === OTHER && (
            <TextInput label="What they do" maxLength={60} placeholder="For example, Tree removal" value={otherCategory} onChange={(e) => setOtherCategory(e.target.value)} />
          )}
          <TextInput label="Company" maxLength={120} value={company} onChange={(e) => setCompany(e.target.value)} />
          <TextInput label="Contact" optional maxLength={120} placeholder="The person to ask for" value={contact} onChange={(e) => setContact(e.target.value)} />
          <TextInput label="Phone" type="tel" autoComplete="off" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
          <TextInput
            label="Email"
            optional
            type="email"
            autoComplete="off"
            maxLength={200}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            invalid={!emailOk}
            invalidText="Enter an email like name@example.com."
          />
          <TextInput label="Note" optional maxLength={500} placeholder="For example, after-hours number or account number" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Stack>
      </ModalBody>
      <ModalFooter>
        <ModalAction
          disabled={!ready}
          onAction={async () => {
            const saved = await saveContractor(
              { id: existing.id, category, company: company.trim(), contact: contact.trim(), phone: phone.trim(), email: email.trim(), notes: notes.trim() },
              user,
            )
            onSaved()
            toast({ kind: "success", title: `Saved ${saved.company || saved.contact}` })
          }}
        >
          {existing.id ? "Save contractor" : "Add contractor"}
        </ModalAction>
      </ModalFooter>
    </>
  )
}
