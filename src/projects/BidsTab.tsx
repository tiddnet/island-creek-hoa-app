import { useState } from "react"
import { Stack, Inline } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Button, ButtonSet } from "@/components/vita/button"
import { Link } from "@/components/vita/link"
import { Tile } from "@/components/vita/tile"
import { Tag } from "@/components/vita/tag"
import { Kpi, KpiGroup } from "@/components/vita/kpi"
import { DataTable, type DataTableColumn } from "@/components/vita/data-table"
import { StructuredList } from "@/components/vita/structured-list"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { TextInput, TextArea } from "@/components/vita/text-input"
import { DatePicker } from "@/components/vita/date-picker"
import { HelperText } from "@/components/vita/helper-text"
import { InlineNotification } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { EmptyState } from "@/components/vita/empty-state"
import { ConfirmModal, Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalAction } from "@/components/vita/modal"
import { Copy, Launch } from "@/components/vita/icons"
import { Receipt } from "@/components/vita/pictograms"
import {
  useBidRequest, openBids, closeBids, updateBidRequest, closingTime, proposeAward, bidPageUrl, money,
  type Project, type Bid, type BidRequest, type QuoteFile,
} from "@/lib/projects"
import { toIso, fromIso } from "@/lib/dates"
import { auth } from "@/lib/auth"
import { openLibraryFile } from "@/lib/bridge"

const longDate = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })

export function BidsTab({ project, bids }: { project: Project; bids: Bid[] | undefined }) {
  const { request, error } = useBidRequest(project.id)
  const [editing, setEditing] = useState(false)

  if (error) return <InlineNotification kind="error" title="Can't load the bid page." subtitle="Check your connection and reload the page." />
  if (request === undefined) return <InlineLoading description="Loading bids" />

  return (
    <Stack gap="xl">
      {!request || editing ? (
        <BidRequestForm project={project} request={request} onDone={() => setEditing(false)} />
      ) : (
        <BidPageSummary project={project} request={request} onEdit={() => setEditing(true)} />
      )}
      {(request || (bids && bids.length > 0)) && <Comparison project={project} bids={bids} />}
    </Stack>
  )
}

/** What vendors see. Publishing it sets the project to Out for bids. */
function BidRequestForm({ project, request, onDone }: { project: Project; request: BidRequest | null; onDone: () => void }) {
  const [scope, setScope] = useState(request?.scope ?? project.description ?? "")
  const [area, setArea] = useState(request?.area ?? "")
  const [contact, setContact] = useState(request?.contact ?? "")
  const [due, setDue] = useState<Date | undefined>(request && request.closesAt.toMillis() > Date.now() ? request.closesAt.toDate() : undefined)
  const today = fromIso(toIso(new Date()))
  const ready = scope.trim() && area.trim() && due && due >= today

  const save = async () => {
    const fields = { title: project.title, scope: scope.trim(), area: area.trim(), contact: contact.trim(), closesAt: closingTime(due!) }
    if (request) await updateBidRequest(project.id, { ...fields, open: true })
    else await openBids(project, fields)
    onDone()
  }

  return (
    <Stack gap="md" className="max-w-2xl">
      <Stack gap="sm">
        <Heading level={2}>{request ? "Edit the bid page" : "Ask vendors for bids"}</Heading>
        <Text tone="muted">
          Vendors see only what you write here, never the budget or owner details. They log in with their email, then send a price,
          timeline, license and insurance details, and a link to their written quote.
        </Text>
      </Stack>
      <TextArea label="Scope of work" rows={6} maxLength={4000} value={scope} onChange={(e) => setScope(e.target.value)} placeholder="Replace 12 rotten deck boards and 2 pilings on the community dock. Haul away debris." />
      <TextInput label="Location" maxLength={120} value={area} onChange={(e) => setArea(e.target.value)} placeholder="Community dock, Island Creek Dr, Avon NC" helperText="A general area is enough. Don't list owners." />
      <TextArea label="Questions and site visits" optional rows={3} maxLength={1000} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Email the board at board@example.com to arrange a site visit." />
      <DatePicker label="Bids due" value={due} onValueChange={setDue} minDate={today} helperText="Bids close at 11:59 PM that day. Late bids are refused." />
      <ButtonSet>
        <Button disabled={!ready} onAction={save} feedback={{ loading: "Publishing", error: "Couldn't publish. Try again." }}>
          {request ? (request.open ? "Save bid page" : "Reopen bidding") : "Open bidding"}
        </Button>
        {request && <Button variant="ghost" onClick={onDone}>Discard changes</Button>}
      </ButtonSet>
    </Stack>
  )
}

function BidPageSummary({ project, request, onEdit }: { project: Project; request: BidRequest; onEdit: () => void }) {
  const [confirmClose, setConfirmClose] = useState(false)
  const closes = request.closesAt.toDate()
  const open = request.open && closes.getTime() > Date.now()
  const url = bidPageUrl(project.id)

  return (
    <Tile>
      <Stack gap="md">
        <Inline justify="between" wrap>
          <Heading level={2}>Bid page</Heading>
          {open ? (
            <StatusIndicator kind="in-progress">Open until {longDate(closes)}</StatusIndicator>
          ) : (
            <StatusIndicator kind="draft">Closed</StatusIndicator>
          )}
        </Inline>
        <Text tone="muted">Send this link to vendors by email or text. Anyone with it can read the scope and send one bid.</Text>
        <Text className="break-all">{url}</Text>
        <ButtonSet>
          <Button
            variant="secondary"
            icon={Copy}
            feedback={{ success: "Link copied", error: "Couldn't copy" }}
            onAction={() => navigator.clipboard.writeText(url)}
          >
            Copy bid link
          </Button>
          <Button variant="secondary" icon={Launch} onClick={() => window.open(url, "_blank", "noopener")}>See as a vendor</Button>
          <Button variant="secondary" onClick={onEdit}>{open ? "Edit bid page" : "Reopen bidding"}</Button>
          {open && <Button variant="danger-ghost" onClick={() => setConfirmClose(true)}>Close bidding</Button>}
        </ButtonSet>
      </Stack>
      <ConfirmModal
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="Close bidding now?"
        description={`Vendors can't send or change bids after this, even though the page said ${longDate(closes)}. You can reopen it later.`}
        confirmLabel="Close bidding"
        danger
        onConfirm={() => closeBids(project.id)}
      />
    </Tile>
  )
}

const columns = (awardedId?: string): DataTableColumn<Bid>[] => [
  {
    key: "company",
    header: "Vendor",
    sortable: true,
    cell: (b) => (
      <Inline gap="sm" wrap>
        <span className="whitespace-normal break-words">{b.company}</span>
        {b.id === awardedId && <Tag tone="success" size="sm">Awarded</Tag>}
      </Inline>
    ),
  },
  { key: "price", header: "Price", align: "end", sortable: true, sortValue: (b) => b.price, cell: (b) => money(b.price) },
  { key: "timeline", header: "Timeline", cell: (b) => <span className="block whitespace-normal break-words">{b.timeline || "—"}</span> },
  { key: "insured", header: "Insured", sortable: true, sortValue: (b) => (b.insured ? 1 : 0), cell: (b) => (b.insured ? "Yes" : "No") },
  {
    key: "quote",
    header: "Quote",
    cell: (b) =>
      b.quoteFile || b.quoteUrl ? (
        <Inline gap="sm" wrap>
          {b.quoteFile && <QuoteFileLink file={b.quoteFile} />}
          {b.quoteUrl && <Link href={b.quoteUrl} target="_blank" rel="noopener noreferrer">{b.quoteFile ? "Open link" : "Open quote"}</Link>}
        </Inline>
      ) : (
        "—"
      ),
  },
  {
    key: "received",
    header: "Received",
    sortable: true,
    sortValue: (b) => b.submittedAt?.toMillis() ?? 0,
    cell: (b) => (b.submittedAt ? b.submittedAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—"),
  },
]

function Comparison({ project, bids }: { project: Project; bids: Bid[] | undefined }) {
  const [awarding, setAwarding] = useState<Bid | null>(null)

  if (!bids) return <InlineLoading description="Loading bids" />
  const prices = bids.map((b) => b.price)
  const lowest = prices.length ? Math.min(...prices) : 0

  return (
    <Stack gap="md">
      <Heading level={2}>Compare bids</Heading>
      <Text tone="muted">Bids are sealed: vendors can't see each other's bids, and only board members can read them.</Text>
      {bids.length > 0 && (
        <KpiGroup>
          <Kpi label="Bids received" value={bids.length} />
          <Kpi label="Lowest price" value={lowest} format={{ style: "currency", currency: "USD", maximumFractionDigits: 0 }} />
          {project.budget != null && <Kpi label="Budget" value={project.budget} format={{ style: "currency", currency: "USD", maximumFractionDigits: 0 }} />}
        </KpiGroup>
      )}
      <DataTable
        label="Bids"
        columns={columns(project.awarded?.bidId)}
        rows={bids}
        emptyState={<EmptyState size="sm" pictogram={Receipt} title="No bids yet" description="Bids appear here as vendors send them." />}
        renderExpanded={(b) => (
          <StructuredList
            condensed
            flush
            label={`${b.company} details`}
            columns={["Detail", "Value"]}
            rows={[
              { id: "contact", cells: ["Contact", b.contactName] },
              { id: "email", cells: ["Email", <Link key="e" href={`mailto:${b.email}`}>{b.email}</Link>] },
              { id: "phone", cells: ["Phone", b.phone || "—"] },
              { id: "license", cells: ["License", b.license || "—"] },
              { id: "insurance", cells: ["Insurance", b.insurance || (b.insured ? "Insured" : "Not insured")] },
              { id: "notes", cells: ["Notes", <span key="n" className="whitespace-pre-wrap">{b.notes || "—"}</span>] },
              ...(b.updatedAt ? [{ id: "updated", cells: ["Last changed", b.updatedAt.toDate().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })] }] : []),
            ]}
          />
        )}
        rowActions={(b) =>
          b.id === project.awarded?.bidId ? null : (
            <Button size="sm" variant="ghost" onClick={() => setAwarding(b)}>Propose award</Button>
          )
        }
      />
      <ProposeAward project={project} bid={awarding} onClose={() => setAwarding(null)} />
    </Stack>
  )
}

/** The board decides awards by vote, so proposing one puts a motion on a meeting's roll call. */
function ProposeAward({ project, bid, onClose }: { project: Project; bid: Bid | null; onClose: () => void }) {
  const [day, setDay] = useState<Date | undefined>(fromIso(toIso(new Date())))
  return (
    <Modal open={!!bid} onOpenChange={(o) => !o && onClose()}>
      <ModalContent>
        <ModalHeader
          title={bid ? `Propose awarding to ${bid.company}?` : "Propose award"}
          description={bid ? `Adds the motion "Award ${project.title} to ${bid.company} for ${money(bid.price)}" to that meeting's roll call.` : undefined}
        />
        <ModalBody>
          <Stack gap="sm">
            <DatePicker label="Meeting" value={day} onValueChange={setDay} />
            <HelperText>When the motion passes, the vendor is recorded and the project moves to In progress.</HelperText>
          </Stack>
        </ModalBody>
        <ModalFooter>
          <ModalAction disabled={!day} onAction={() => bid && day && proposeAward(project, bid, toIso(day))}>Propose award</ModalAction>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}

/** A quote PDF kept in the HOA's Google Drive. It opens through the bridge, which checks the board login. */
function QuoteFileLink({ file }: { file: QuoteFile }) {
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle")
  const user = auth.currentUser
  if (!user) return null
  return (
    <Inline gap="sm">
      <Link
        href="#"
        onClick={(e) => {
          e.preventDefault()
          setState("opening")
          openLibraryFile(file.id, user).then(() => setState("idle"), () => setState("failed"))
        }}
      >
        Open PDF
      </Link>
      {state === "opening" && <InlineLoading description="Opening" />}
      {state === "failed" && <InlineLoading status="error" description="Couldn't open" />}
    </Inline>
  )
}
