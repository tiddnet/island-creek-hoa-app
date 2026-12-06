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
import { NumberInput } from "@/components/vita/number-input"
import { FileUploader, type UploadFile } from "@/components/vita/file-uploader"
import { Add, Copy, Launch } from "@/components/vita/icons"
import { Receipt } from "@/components/vita/pictograms"
import {
  useBidRequest, openBids, closeBids, updateBidRequest, closingTime, proposeAward, bidPageUrl, money, recordBid, updateVendorBid, deleteRecordedBid,
  type Project, type Bid, type BidRequest, type QuoteFile, type RecordedBidFields,
} from "@/lib/projects"
import { toIso, fromIso } from "@/lib/dates"
import { auth } from "@/lib/auth"
import { openLibraryFile, uploadToLibrary, pdfProblem, bridgeReady, MAX_PDF_MB, UPLOAD_ACCEPT, UPLOAD_KINDS, BridgeError } from "@/lib/bridge"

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
      <Comparison project={project} bids={bids} />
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
          Vendors see only what you write here, never the budget or owner details. They log in with their email, then attach their
          written quote and enter its total price.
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
        <Text tone="muted">Send this link to vendors by email or text. They log in with their email to read the scope and send one bid.</Text>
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
        {b.enteredBy && <Tag size="sm">Entered by the board</Tag>}
      </Inline>
    ),
  },
  { key: "price", header: "Price", align: "end", sortable: true, sortValue: (b) => b.price, cell: (b) => money(b.price) },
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
    sortValue: (b) => receivedDate(b)?.getTime() ?? 0,
    cell: (b) => receivedDate(b)?.toLocaleDateString("en-US", { month: "short", day: "numeric" }) ?? "—",
  },
]

/** A bid the board entered keeps the day it actually arrived; a vendor's bid, the day they sent it. */
const receivedDate = (b: Bid) => (b.receivedOn ? fromIso(b.receivedOn) : b.submittedAt?.toDate())

function Comparison({ project, bids }: { project: Project; bids: Bid[] | undefined }) {
  const [awarding, setAwarding] = useState<Bid | null>(null)
  // null: closed. "new": recording a new bid. A bid: changing one the board entered.
  const [recording, setRecording] = useState<Bid | "new" | null>(null)
  const [removing, setRemoving] = useState<Bid | null>(null)

  if (!bids) return <InlineLoading description="Loading bids" />
  const prices = bids.map((b) => b.price)
  const lowest = prices.length ? Math.min(...prices) : 0

  return (
    <Stack gap="md">
      <Inline justify="between" wrap>
        <Heading level={2}>Compare bids</Heading>
        <Button variant="secondary" icon={Add} onClick={() => setRecording("new")}>Record a bid</Button>
      </Inline>
      <Text tone="muted">
        Bids are sealed: vendors can't see each other's bids, and only board members can read them. Got a bid by email or on paper? Record it here so it's compared with the rest.
      </Text>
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
        emptyState={<EmptyState size="sm" pictogram={Receipt} title="No bids yet" description="Bids appear here as vendors send them. Record one that came by email or on paper." />}
        renderExpanded={(b) => (
          <StructuredList
            condensed
            flush
            label={`${b.company} details`}
            columns={["Detail", "Value"]}
            rows={[
              { id: "contact", cells: ["Contact", b.contactName] },
              { id: "email", cells: ["Email", b.email ? <Link key="e" href={`mailto:${b.email}`}>{b.email}</Link> : "—"] },
              { id: "phone", cells: ["Phone", b.phone || "—"] },
              // Older bids asked for these on the form; newer ones keep them in the written quote.
              ...(b.timeline ? [{ id: "timeline", cells: ["Timeline", b.timeline] }] : []),
              ...(b.license ? [{ id: "license", cells: ["License", b.license] }] : []),
              ...(b.insurance || b.insured ? [{ id: "insurance", cells: ["Insurance", b.insurance || "Insured"] }] : []),
              { id: "notes", cells: ["Notes", <span key="n" className="whitespace-pre-wrap">{b.notes || "—"}</span>] },
              ...(b.enteredBy ? [{ id: "entered", cells: ["Entered by", b.enteredBy] }] : []),
              ...(b.updatedBy ? [{ id: "changedBy", cells: ["Changed by", `${b.updatedBy} (board)`] }] : []),
              ...(b.updatedAt ? [{ id: "updated", cells: ["Last changed", b.updatedAt.toDate().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })] }] : []),
            ]}
          />
        )}
        rowActions={(b) => {
          const award = b.id === project.awarded?.bidId ? null : <Button size="sm" variant="ghost" onClick={() => setAwarding(b)}>Propose award</Button>
          // Any bid can be changed by the board when a vendor emails a revision; only bids the board entered can be removed.
          return (
            <ButtonSet>
              <Button size="sm" variant="ghost" onClick={() => setRecording(b)}>Edit</Button>
              {b.enteredBy && b.id !== project.awarded?.bidId && <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(b)}>Remove</Button>}
              {award}
            </ButtonSet>
          )
        }}
      />
      <ProposeAward project={project} bid={awarding} onClose={() => setAwarding(null)} />
      <RecordBid
        key={recording === "new" ? "new" : recording?.id ?? "closed"}
        project={project}
        bid={recording === "new" ? null : recording}
        open={recording !== null}
        onClose={() => setRecording(null)}
      />
      <ConfirmModal
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={removing ? `Remove ${removing.company}'s bid?` : "Remove bid?"}
        description="It leaves the comparison. A quote file stays in the Library."
        confirmLabel="Remove bid"
        danger
        onConfirm={() => removing && deleteRecordedBid(project.id, removing.id)}
      />
    </Stack>
  )
}

const noBid: RecordedBidFields = {
  company: "", contactName: "", email: "", phone: "", license: "", insured: false, insurance: "", price: 0, timeline: "",
  quoteUrl: "", quoteFile: null, notes: "", receivedOn: "",
}

/** A bid that came by email or on paper, entered by a board member so it sits in the comparison with the rest. */
function RecordBid({ project, bid, open, onClose }: { project: Project; bid: Bid | null; open: boolean; onClose: () => void }) {
  const [f, setF] = useState<RecordedBidFields>(() => (bid ? { ...noBid, ...Object.fromEntries(Object.keys(noBid).map((k) => [k, bid[k as keyof Bid] ?? noBid[k as keyof RecordedBidFields]])) } as RecordedBidFields : noBid))
  const [price, setPrice] = useState<number | null>(bid ? bid.price : null)
  const [received, setReceived] = useState<Date | undefined>(bid?.receivedOn ? fromIso(bid.receivedOn) : undefined)
  const [upload, setUpload] = useState<UploadFile | null>(null)
  const set = <K extends keyof RecordedBidFields>(k: K) => (v: RecordedBidFields[K]) => setF((x) => ({ ...x, [k]: v }))
  const user = auth.currentUser
  const today = new Date()

  const urlOk = !f.quoteUrl.trim() || /^https:\/\/\S{1,500}$/.test(f.quoteUrl.trim())
  const ready = !!user && f.company.trim() && f.contactName.trim() && price != null && price >= 0 && urlOk && upload?.status !== "uploading"

  const addPdf = (picked: File[]) => {
    const pdf = picked[0]
    if (!pdf || !user) return
    const problem = pdfProblem(pdf)
    if (problem) return setUpload({ id: "pdf", name: pdf.name, status: "error", error: problem })
    setUpload({ id: "pdf", name: pdf.name, status: "uploading" })
    uploadToLibrary("quotes", pdf, user).then(
      (r) => { setUpload(null); set("quoteFile")(r) },
      (e) => setUpload({ id: "pdf", name: pdf.name, status: "error", error: e instanceof BridgeError && e.code !== "failed" ? e.message : "The upload didn't finish. Check your connection and try again." }),
    )
  }

  // A vendor's own bid (sent from the bid page) keeps their email and the day they sent it.
  const vendorsOwn = !!bid && !bid.enteredBy
  const save = async () => {
    const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])) as RecordedBidFields
    if (vendorsOwn) {
      const { email: _email, receivedOn: _received, ...rest } = clean
      await updateVendorBid(project.id, user!, bid.id, { ...rest, price: price! })
    } else {
      await recordBid(project.id, user!, { ...clean, price: price!, receivedOn: received ? toIso(received) : "" }, bid?.id)
    }
    onClose()
  }

  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()}>
      <ModalContent size="lg">
        <ModalHeader
          title={bid ? `Edit ${bid.company}'s bid` : "Record a bid"}
          description={
            vendorsOwn
              ? `For a revision ${bid.company} sent by email: a new total, a new quote or notes. The bid shows you changed it.`
              : bid ? "Update it when the vendor sends a revision." : "For a bid that came by email, by phone or on paper. It's marked as entered by the board."
          }
        />
        <ModalBody scroll>
          <Stack gap="md">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput label="Company" maxLength={120} value={f.company} onChange={(e) => set("company")(e.target.value)} />
              <TextInput label="Contact name" maxLength={120} value={f.contactName} onChange={(e) => set("contactName")(e.target.value)} />
              {!vendorsOwn && <TextInput label="Email" optional type="email" maxLength={200} value={f.email} onChange={(e) => set("email")(e.target.value)} />}
              <TextInput label="Phone" optional type="tel" maxLength={40} value={f.phone} onChange={(e) => set("phone")(e.target.value)} />
              <NumberInput label="Total price" unit="USD" min={0} step={100} value={price} onValueChange={setPrice} helperText="The total from the quote." />
              {!vendorsOwn && <DatePicker label="Received" optional value={received} onValueChange={setReceived} maxDate={today} />}
            </div>
            {bridgeReady && (
              f.quoteFile ? (
                <Inline gap="sm" wrap>
                  <Text>Written quote: {f.quoteFile.name}</Text>
                  <Button size="sm" variant="ghost" onClick={() => set("quoteFile")(null)}>Replace</Button>
                </Inline>
              ) : (
                <FileUploader
                  variant="button"
                  multiple={false}
                  label="Written quote"
                  description={`${UPLOAD_KINDS}, up to ${MAX_PDF_MB} MB. Saved in Library, Vendor quotes.`}
                  accept={UPLOAD_ACCEPT}
                  maxSizeMb={MAX_PDF_MB}
                  files={upload ? [upload] : []}
                  onFilesAdded={addPdf}
                  onRemove={() => setUpload(null)}
                />
              )
            )}
            <TextInput
              label={bridgeReady ? "Or a link to the written quote" : "Link to the written quote"}
              optional
              type="url"
              inputMode="url"
              maxLength={500}
              placeholder="https://"
              invalid={!urlOk}
              invalidText="Use a full link that starts with https://"
              value={f.quoteUrl}
              onChange={(e) => set("quoteUrl")(e.target.value)}
            />
            <TextArea label="Notes" optional rows={3} maxLength={2000} placeholder="Anything not in the quote, such as a phone conversation" value={f.notes} onChange={(e) => set("notes")(e.target.value)} />
          </Stack>
        </ModalBody>
        <ModalFooter>
          <ModalAction disabled={!ready} onAction={save}>{bid ? "Save bid" : "Record bid"}</ModalAction>
        </ModalFooter>
      </ModalContent>
    </Modal>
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

/** A quote file kept in the HOA's Google Drive. It opens through the bridge, which checks the board login. */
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
        {/\.pdf$/i.test(file.name) ? "Open PDF" : /\.(jpe?g|png)$/i.test(file.name) ? "Open photo" : "Download quote"}
      </Link>
      {state === "opening" && <InlineLoading description="Opening" />}
      {state === "failed" && <InlineLoading status="error" description="Couldn't open" />}
    </Inline>
  )
}
