import { useEffect, useRef, useState } from "react"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/vita/tabs"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { Dropdown } from "@/components/vita/dropdown"
import { TextInput, TextArea } from "@/components/vita/text-input"
import { NumberInput } from "@/components/vita/number-input"
import { Button } from "@/components/vita/button"
import { Timeline } from "@/components/vita/timeline"
import { Callout, InlineNotification } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { EmptyState } from "@/components/vita/empty-state"
import { SiteNav } from "@/shared/SiteNav"
import {
  STATUSES, statusLabel, statusKind, money, useProject, useBids, useLinkedMeetings, updateProject, setStatus, addUpdate,
  applyOutcome, type Project,
} from "@/lib/projects"
import { formatDay } from "@/lib/dates"
import { BidsTab } from "./BidsTab"
import { MeetingsTab } from "./MeetingsTab"

const base = import.meta.env.BASE_URL

export function ProjectDetail({ id }: { id: string }) {
  const { project, error } = useProject(id)
  const { bids } = useBids(project ? id : null)
  const links = Object.entries(project?.motions ?? {}).sort((a, b) => a[1].created - b[1].created)
  const meetings = useLinkedMeetings(links.map(([, l]) => l.date))

  // A linked motion that passed updates the project (Approved, or the awarded vendor). Each one is applied once.
  const applied = useRef(new Set<string>())
  useEffect(() => {
    if (!project) return
    for (const [linkId, link] of links) {
      const result = meetings[link.date]?.motions?.[link.motionId]?.result
      const key = `${linkId}:${result?.outcome}`
      if (result?.outcome !== "passed" || applied.current.has(key)) continue
      if (link.kind === "award" && !bids) continue
      applied.current.add(key)
      void applyOutcome(project, link, bids)
    }
  })

  const header = (title: string) => (
    <PageHeader
      breadcrumb={[{ label: "Projects", href: `${base}projects.html` }, { label: title }]}
      title={title}
      status={project ? <StatusIndicator kind={statusKind[project.status]}>{statusLabel[project.status]}</StatusIndicator> : undefined}
      actions={<SiteNav current="projects" />}
    />
  )

  if (error) {
    return (
      <>
        {header("Project")}
        <Container className="py-5">
          <InlineNotification kind="error" title="Can't load this project." subtitle="Check your connection and reload the page." />
        </Container>
      </>
    )
  }
  if (project === undefined) {
    return (
      <>
        {header("Project")}
        <Container className="py-5"><InlineLoading description="Loading project" /></Container>
      </>
    )
  }
  if (project === null) {
    return (
      <>
        {header("Project")}
        <Container className="py-5">
          <EmptyState title="This project doesn't exist" description="It may have been removed. Go back to the list of projects." action={<Button variant="secondary" onClick={() => (location.href = `${base}projects.html`)}>See all projects</Button>} />
        </Container>
      </>
    )
  }

  return (
    <>
      {header(project.title)}
      <Container className="py-5">
        <Tabs defaultValue={new URLSearchParams(location.search).get("tab") ?? "overview"}>
          <TabsList aria-label="Project">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="bids">Bids{bids?.length ? ` (${bids.length})` : ""}</TabsTrigger>
            <TabsTrigger value="meetings">Meetings{links.length ? ` (${links.length})` : ""}</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="pt-5">
            <Overview project={project} />
          </TabsContent>
          <TabsContent value="bids" className="pt-5">
            <BidsTab project={project} bids={bids} />
          </TabsContent>
          <TabsContent value="meetings" className="pt-5">
            <MeetingsTab project={project} links={links} meetings={meetings} bids={bids} />
          </TabsContent>
        </Tabs>
      </Container>
    </>
  )
}

/** Saves a field when the person leaves it, and only if it changed. */
function useDraft<T>(value: T) {
  const [draft, setDraft] = useState(value)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setDraft(value)
  }, [value])
  return { draft, setDraft, onFocus: () => (focused.current = true), onBlurDone: () => (focused.current = false) }
}

function Overview({ project }: { project: Project }) {
  const title = useDraft(project.title)
  const lead = useDraft(project.lead ?? "")
  const description = useDraft(project.description ?? "")
  const [budget, setBudget] = useState<number | null>(project.budget ?? null)
  useEffect(() => setBudget(project.budget ?? null), [project.budget])
  const [update, setUpdate] = useState("")

  const updates = Object.entries(project.updates ?? {})
    .map(([id, u]) => ({ id, ...u, ms: u.at?.toMillis?.() ?? 0 }))
    .sort((a, b) => b.ms - a.ms)

  return (
    <Stack gap="xl">
      {project.awarded && (
        <Callout kind="success" title={`Awarded to ${project.awarded.company} for ${money(project.awarded.price)}`}>
          Approved at the {formatDay(project.awarded.date)} meeting.
        </Callout>
      )}
      <Stack gap="md">
        <Heading level={2}>Details</Heading>
        <div className="grid gap-4 md:grid-cols-2">
          <TextInput
            label="Project"
            maxLength={120}
            value={title.draft}
            onFocus={title.onFocus}
            onChange={(e) => title.setDraft(e.target.value)}
            onBlur={() => {
              title.onBlurDone()
              const t = title.draft.trim()
              if (t && t !== project.title) void updateProject(project.id, { title: t })
              else title.setDraft(project.title)
            }}
          />
          <Dropdown
            label="Status"
            items={STATUSES.map((s) => ({ value: s, label: statusLabel[s] }))}
            value={project.status}
            onValueChange={(v) => v !== project.status && setStatus(project.id, v as Project["status"])}
            helperText="Changes are logged in the history below."
          />
          <TextInput
            label="Lead"
            optional
            placeholder="Board member in charge"
            maxLength={80}
            value={lead.draft}
            onFocus={lead.onFocus}
            onChange={(e) => lead.setDraft(e.target.value)}
            onBlur={() => {
              lead.onBlurDone()
              if (lead.draft.trim() !== (project.lead ?? "")) void updateProject(project.id, { lead: lead.draft.trim() })
            }}
          />
          <NumberInput
            label="Budget"
            optional
            unit="USD"
            min={0}
            step={100}
            value={budget}
            onValueChange={setBudget}
            onBlur={() => budget !== (project.budget ?? null) && updateProject(project.id, { budget })}
            helperText="Not shown to vendors."
          />
        </div>
        <TextArea
          label="Description"
          optional
          rows={4}
          maxLength={2000}
          placeholder="What needs doing and why"
          value={description.draft}
          onFocus={description.onFocus}
          onChange={(e) => description.setDraft(e.target.value)}
          onBlur={() => {
            description.onBlurDone()
            if (description.draft.trim() !== (project.description ?? "")) void updateProject(project.id, { description: description.draft.trim() })
          }}
        />
      </Stack>

      <Stack gap="md">
        <Heading level={2}>History</Heading>
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault()
            const t = update.trim()
            if (!t) return
            void addUpdate(project.id, t)
            setUpdate("")
          }}
        >
          <TextInput className="w-full sm:flex-1" label="Update" placeholder="Site visit with 2 vendors on Friday" maxLength={500} value={update} onChange={(e) => setUpdate(e.target.value)} />
          <Button type="submit" variant="secondary" disabled={!update.trim()}>Add update</Button>
        </form>
        {updates.length === 0 ? (
          <Text tone="muted">No updates yet.</Text>
        ) : (
          <Timeline
            label="Project history"
            events={updates.map((u) => ({
              id: u.id,
              date: u.ms ? new Date(u.ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Now",
              title: u.text,
            }))}
          />
        )}
        <Text variant="footnote" tone="muted">Newest first. Status changes, bidding and meeting decisions are added automatically.</Text>
      </Stack>
    </Stack>
  )
}
