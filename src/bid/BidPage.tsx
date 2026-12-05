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
import { Receipt } from "@/components/vita/pictograms"
import { EmailLogin } from "@/shared/EmailLogin"
import { useUser, logOut } from "@/lib/auth"
import { useBidRequest, useMyBid, submitBid, money, type BidFields, type BidRequest, type Bid } from "@/lib/projects"
import type { User } from "firebase/auth"

const projectId = new URLSearchParams(location.search).get("p")
const when = (d: Date) => d.toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })

/** The public page a vendor opens from the board's link. Shows only what the board published. */
export function BidPage() {
  const { request, error } = useBidRequest(projectId)

  if (!projectId || request === null) {
    return (
      <Container className="py-5">
        <EmptyState size="lg" pictogram={Receipt} title="This bid page isn't available" description="Check the link you were sent, or ask the Island Creek HOA board for a new one." />
      </Container>
    )
  }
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
          <YourBid request={request} open={open} />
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

function YourBid({ request, open }: { request: BidRequest; open: boolean }) {
  const user = useUser()
  const { bid, error } = useMyBid(projectId, user?.uid ?? null)
  const closes = when(request.closesAt.toDate())

  if (user === undefined) return <InlineLoading description="Loading" />
  if (!user) {
    return open ? (
      <EmailLogin
        title="Send a bid"
        intro="Enter your work email and we'll send you a link that brings you back here. No password needed. Your bid is sealed: only the HOA board can read it."
      />
    ) : (
      <Callout kind="info" title="Bidding has closed">The board is no longer taking bids for this project.</Callout>
    )
  }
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

const blank: BidFields = { company: "", contactName: "", phone: "", license: "", insured: false, insurance: "", price: 0, timeline: "", quoteUrl: "", notes: "" }
const pick = (b: Bid | null): BidFields => (b ? { ...blank, ...Object.fromEntries(Object.keys(blank).map((k) => [k, b[k as keyof BidFields]])) } as BidFields : blank)

function BidForm({ user, bid }: { user: User; bid: Bid | null }) {
  const [f, setF] = useState<BidFields>(pick(bid))
  const [price, setPrice] = useState<number | null>(bid ? bid.price : null)
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle")
  useEffect(() => { if (bid) { setF(pick(bid)); setPrice(bid.price) } }, [bid?.updatedAt?.toMillis(), bid?.submittedAt?.toMillis()])
  const set = <K extends keyof BidFields>(k: K) => (v: BidFields[K]) => setF((x) => ({ ...x, [k]: v }))

  const urlOk = !f.quoteUrl.trim() || /^https:\/\/\S{1,500}$/.test(f.quoteUrl.trim())
  const ready = f.company.trim() && f.contactName.trim() && f.timeline.trim() && price != null && price >= 0 && urlOk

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
        <TextInput
          label="Link to your written quote"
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
