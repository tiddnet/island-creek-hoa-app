import { useEffect, useState } from "react"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Button } from "@/components/vita/button"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { TextInput, TextArea } from "@/components/vita/text-input"
import { NumberInput } from "@/components/vita/number-input"
import { Checkbox } from "@/components/vita/checkbox"
import { Callout, InlineNotification } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { EmptyState } from "@/components/vita/empty-state"
import { Separator } from "@/components/vita/separator"
import { Link } from "@/components/vita/link"
import { FileUploader, type UploadFile } from "@/components/vita/file-uploader"
import { Receipt } from "@/components/vita/pictograms"
import { EmailLogin } from "@/shared/EmailLogin"
import { useUser, logOut } from "@/lib/auth"
import { useBidRequest, useMyBid, submitBid, money, type BidFields, type BidRequest, type Bid, type QuoteFile } from "@/lib/projects"
import type { User } from "firebase/auth"
import { bridgeReady, uploadBidQuote, pdfProblem, MAX_PDF_MB, BridgeError } from "@/lib/bridge"

const projectId = new URLSearchParams(location.search).get("p")
const when = (d: Date) => d.toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })

const unavailable = (
  <Container className="py-5">
    <EmptyState size="lg" pictogram={Receipt} title="This bid page isn't available" description="Check the link you were sent, or ask the Island Creek HOA board for a new one." />
  </Container>
)

/**
 * The page a vendor opens from the board's link. Like the rest of the site it's behind login, but any
 * verified email will do (firestore.rules: bidRequests): the vendor logs in, then sees the scope and bids.
 * Vendors never become members, so they see nothing else.
 */
export function BidPage() {
  const user = useUser()
  if (!projectId) return unavailable
  if (user === undefined) return <Container className="py-5"><InlineLoading description="Checking login" /></Container>
  if (!user) {
    return (
      <>
        <PageHeader title="Island Creek HOA bid page" description="Island Creek HOA, Avon NC, is asking for bids." />
        <Container width="readable" className="py-5">
          <EmailLogin
            title="Log in to see the project"
            intro="Enter your work email and we'll send you a link that brings you back here. No password needed. Once you're in, you'll see the scope and deadline and can send a sealed bid that only the HOA board can read."
          />
        </Container>
      </>
    )
  }
  return <BidRequestPage user={user} />
}

function BidRequestPage({ user }: { user: User }) {
  const { request, error } = useBidRequest(projectId)

  if (request === null) return unavailable
  if (error) {
    return (
      <Container className="py-5">
        <InlineNotification kind="error" title="Can't load this bid page." subtitle="Check your connection and reload the page." />
      </Container>
    )
  }
  if (!request) {
    return (
      <Container className="py-5"><InlineLoading description="Loading" /></Container>
    )
  }

  const closes = request.closesAt.toDate()
  const open = request.open && closes.getTime() > Date.now()

  return (
    <>
      <PageHeader
        title={request.title}
        description="Island Creek HOA, Avon NC, is asking for bids."
        status={open ? <StatusIndicator kind="in-progress">Bids due {when(closes)}</StatusIndicator> : <StatusIndicator kind="draft">Bidding closed</StatusIndicator>}
      />
      <Container width="readable" className="py-5">
        <Stack gap="xl">
          <Scope request={request} />
          <Separator />
          <YourBid user={user} request={request} open={open} />
        </Stack>
      </Container>
    </>
  )
}

function Scope({ request }: { request: BidRequest }) {
  return (
    <Stack gap="lg">
      <Stack gap="sm">
        <Heading level={2}>Scope of work</Heading>
        <Text className="whitespace-pre-wrap">{request.scope}</Text>
      </Stack>
      <Stack gap="sm">
        <Heading level={3}>Location</Heading>
        <Text>{request.area}</Text>
      </Stack>
      {request.contact && (
        <Stack gap="sm">
          <Heading level={3}>Questions and site visits</Heading>
          <Text className="whitespace-pre-wrap">{request.contact}</Text>
        </Stack>
      )}
    </Stack>
  )
}

function YourBid({ user, request, open }: { user: User; request: BidRequest; open: boolean }) {
  const { bid, error } = useMyBid(projectId, user.uid)
  const closes = when(request.closesAt.toDate())

  if (error) return <InlineNotification kind="error" title="Can't load your bid." subtitle="Check your connection and reload the page." />
  if (bid === undefined) return <InlineLoading description="Loading your bid" />

  return (
    <Stack gap="lg">
      <Stack gap="sm">
        <Heading level={2}>{bid ? "Your bid" : "Send a bid"}</Heading>
        <Inline gap="sm" wrap>
          <Text tone="muted">Logged in as {user.email}.</Text>
          <Link href="#" onClick={(e) => { e.preventDefault(); void logOut() }}>Log out</Link>
        </Inline>
      </Stack>
      {bid?.submittedAt && (
        <InlineNotification
          kind="success"
          title={`Bid received ${when(bid.submittedAt.toDate())}`}
          subtitle={open ? `You can change it until ${closes}. The board reviews bids after that.` : "Bidding has closed. The board will contact you if it has questions."}
        />
      )}
      {open ? (
        <BidForm user={user} bid={bid} />
      ) : bid ? (
        <Text>{bid.company}: {money(bid.price)}, {bid.timeline}</Text>
      ) : (
        <Callout kind="info" title="Bidding has closed">The board is no longer taking bids for this project.</Callout>
      )}
    </Stack>
  )
}

const blank: BidFields = { company: "", contactName: "", phone: "", license: "", insured: false, insurance: "", price: 0, timeline: "", quoteUrl: "", quoteFile: null, notes: "" }
const pick = (b: Bid | null): BidFields => (b ? { ...blank, ...Object.fromEntries(Object.keys(blank).map((k) => [k, b[k as keyof BidFields]])) } as BidFields : blank)

function BidForm({ user, bid }: { user: User; bid: Bid | null }) {
  const [f, setF] = useState<BidFields>(pick(bid))
  const [price, setPrice] = useState<number | null>(bid ? bid.price : null)
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle")
  const [uploading, setUploading] = useState(false)
  useEffect(() => { if (bid) { setF(pick(bid)); setPrice(bid.price) } }, [bid?.updatedAt?.toMillis(), bid?.submittedAt?.toMillis()])
  const set = <K extends keyof BidFields>(k: K) => (v: BidFields[K]) => setF((x) => ({ ...x, [k]: v }))

  const urlOk = !f.quoteUrl.trim() || /^https:\/\/\S{1,500}$/.test(f.quoteUrl.trim())
  const ready = f.company.trim() && f.contactName.trim() && f.timeline.trim() && price != null && price >= 0 && urlOk && !uploading

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready) return
        setState("sending")
        const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])) as BidFields
        submitBid(projectId!, user, { ...clean, price: price! }, !!bid).then(() => setState("idle"), () => setState("failed"))
      }}
    >
      <Stack gap="md">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label="Company" autoComplete="organization" maxLength={120} value={f.company} onChange={(e) => set("company")(e.target.value)} />
          <TextInput label="Contact name" autoComplete="name" maxLength={120} value={f.contactName} onChange={(e) => set("contactName")(e.target.value)} />
          <TextInput label="Phone" optional type="tel" autoComplete="tel" maxLength={40} value={f.phone} onChange={(e) => set("phone")(e.target.value)} />
          <TextInput label="License number" optional maxLength={200} value={f.license} onChange={(e) => set("license")(e.target.value)} />
          <NumberInput label="Price" unit="USD" min={0} step={100} value={price} onValueChange={setPrice} helperText="Total for the whole scope." />
          <TextInput label="Timeline" maxLength={200} placeholder="Start in 2 weeks, 5 working days" value={f.timeline} onChange={(e) => set("timeline")(e.target.value)} />
        </div>
        <Checkbox label="We carry general liability insurance" checked={f.insured} onCheckedChange={(v) => set("insured")(v === true)} />
        {f.insured && (
          <TextInput label="Insurer and policy number" optional maxLength={300} value={f.insurance} onChange={(e) => set("insurance")(e.target.value)} />
        )}
        {bridgeReady && (
          <QuotePdf
            user={user}
            company={f.company.trim()}
            file={f.quoteFile}
            onChange={(q) => set("quoteFile")(q)}
            onBusy={setUploading}
          />
        )}
        <TextInput
          label={bridgeReady ? "Or a link to your written quote" : "Link to your written quote"}
          optional
          type="url"
          inputMode="url"
          maxLength={500}
          placeholder="https://"
          value={f.quoteUrl}
          onChange={(e) => set("quoteUrl")(e.target.value)}
          helperText="A shared Google Drive, Dropbox or OneDrive link, or a page on your own site. Anyone with the link should be able to view it."
          invalid={!urlOk}
          invalidText="Enter a link that starts with https://"
        />
        <TextArea label="Notes" optional rows={4} maxLength={2000} placeholder="What's included, warranty, materials" value={f.notes} onChange={(e) => set("notes")(e.target.value)} />
        {state === "failed" && (
          <InlineNotification kind="error" title="Your bid wasn't sent." subtitle="Bidding may have just closed, or the connection dropped. Reload the page and try again." />
        )}
        <div>
          <Button type="submit" size="lg" disabled={!ready} loading={state === "sending"}>{bid ? "Update bid" : "Send bid"}</Button>
        </div>
      </Stack>
    </form>
  )
}

/**
 * The vendor's written quote as a PDF. It uploads as soon as it's picked, straight to the HOA's Google Drive,
 * and is attached to the bid when the bid is sent. Picking another PDF replaces it.
 */
function QuotePdf({ user, company, file, onChange, onBusy }: {
  user: User
  company: string
  file: QuoteFile | null
  onChange: (f: QuoteFile | null) => void
  onBusy: (busy: boolean) => void
}) {
  const [pending, setPending] = useState<UploadFile | null>(null)
  const shown: UploadFile[] = pending ? [pending] : file ? [{ id: file.id, name: file.name, status: "complete" }] : []

  const add = (picked: File[]) => {
    const pdf = picked[0]
    if (!pdf) return
    const problem = pdfProblem(pdf)
    if (problem) return setPending({ id: "pending", name: pdf.name, status: "error", error: problem })
    setPending({ id: "pending", name: pdf.name, status: "uploading" })
    onBusy(true)
    uploadBidQuote(projectId!, company, pdf, user)
      .then(
        (r) => {
          setPending(null)
          onChange(r)
        },
        (e) =>
          setPending({
            id: "pending",
            name: pdf.name,
            status: "error",
            error: e instanceof BridgeError && e.code !== "failed" ? e.message : "The upload didn't finish. Check your connection and try again.",
          }),
      )
      .finally(() => onBusy(false))
  }

  return (
    <FileUploader
      variant="button"
      multiple={false}
      label="Written quote"
      description={`Optional. One PDF, up to ${MAX_PDF_MB} MB. Only the HOA board can open it.`}
      accept=".pdf,application/pdf"
      maxSizeMb={MAX_PDF_MB}
      files={shown}
      onFilesAdded={add}
      onRemove={() => {
        if (pending) setPending(null)
        else onChange(null)
      }}
    />
  )
}
