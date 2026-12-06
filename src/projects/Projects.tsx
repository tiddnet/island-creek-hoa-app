import { useState } from "react"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { Text } from "@/components/vita/text"
import { Button } from "@/components/vita/button"
import { Link } from "@/components/vita/link"
import { DataTable, type DataTableColumn } from "@/components/vita/data-table"
import { StatusIndicator } from "@/components/vita/status-indicator"
import { EmptyState } from "@/components/vita/empty-state"
import { InlineNotification } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalAction } from "@/components/vita/modal"
import { TextInput, TextArea } from "@/components/vita/text-input"
import { Add } from "@/components/vita/icons"
import { Tools, Lock_01 } from "@/components/vita/pictograms"
import { SiteNav } from "@/shared/SiteNav"
import { EmailLogin } from "@/shared/EmailLogin"
import { useUser, logOut } from "@/lib/auth"
import { useIsBoard, useProjects, createProject, statusLabel, statusKind, money, type Project } from "@/lib/projects"
import { ProjectDetail } from "./ProjectDetail"

const base = import.meta.env.BASE_URL
export const projectHref = (id: string) => `${base}projects.html?id=${encodeURIComponent(id)}`

/** Projects are board-only for now: bids are sealed, and budgets shouldn't reach vendors. */
export function Projects() {
  const user = useUser()
  const board = useIsBoard(user)
  const id = new URLSearchParams(location.search).get("id")

  let body: React.ReactNode
  if (user === undefined || (user && board === undefined)) {
    body = <InlineLoading description="Loading projects" />
  } else if (!user) {
    body = <EmailLogin title="Log in to see projects" intro="Projects and bids are for board members. Enter your email and we'll send you a login link." />
  } else if (!board) {
    body = (
      <EmptyState
        pictogram={Lock_01}
        title="Projects are for board members"
        description={`${user.email} isn't on the board list. Ask a board member to add you on the Members page.`}
        action={<Button variant="secondary" onClick={() => logOut()}>Log out</Button>}
      />
    )
  } else if (id) {
    return <ProjectDetail id={id} />
  } else {
    body = <ProjectList />
  }

  return (
    <>
      <PageHeader title="Projects" description="Community work, from proposal to done." actions={<SiteNav current="projects" />} />
      <Container className="py-5">{body}</Container>
    </>
  )
}

type Row = Project

const columns: DataTableColumn<Row>[] = [
  {
    key: "title",
    header: "Project",
    sortable: true,
    cell: (p) => <Link href={projectHref(p.id)} className="block whitespace-normal break-words">{p.title}</Link>,
  },
  {
    key: "status",
    header: "Status",
    sortable: true,
    sortValue: (p) => ["proposed", "approved", "bidding", "in-progress", "done"].indexOf(p.status),
    cell: (p) => <StatusIndicator kind={statusKind[p.status]} size="sm">{statusLabel[p.status]}</StatusIndicator>,
  },
  { key: "lead", header: "Lead", sortable: true, cell: (p) => p.lead || "—" },
  {
    key: "budget",
    header: "Budget",
    align: "end",
    sortable: true,
    sortValue: (p) => p.budget ?? -1,
    cell: (p) => (p.budget != null ? money(p.budget) : "—"),
  },
  {
    key: "vendor",
    header: "Vendor",
    sortable: true,
    sortValue: (p) => p.awarded?.company ?? "",
    cell: (p) => p.awarded?.company ?? "—",
  },
]

function ProjectList() {
  const { projects, error } = useProjects(true)
  const [adding, setAdding] = useState(false)

  if (error) return <InlineNotification kind="error" title="Can't load projects." subtitle="Check your connection and reload the page." />
  if (!projects) return <InlineLoading description="Loading projects" />

  return (
    <Stack gap="lg">
      {projects.length === 0 ? (
        <EmptyState
          size="lg"
          pictogram={Tools}
          title="Add your first project"
          description="Track a dock repair or landscaping job from proposal to done, collect vendor bids and tie it to the meetings that approved it."
          action={<Button icon={Add} onClick={() => setAdding(true)}>New project</Button>}
        />
      ) : (
        <DataTable
          label="Projects"
          columns={columns}
          rows={projects}
          toolbar={
            <Inline justify="end" className="w-full">
              <Button icon={Add} onClick={() => setAdding(true)}>New project</Button>
            </Inline>
          }
        />
      )}
      <Text variant="footnote" tone="muted">Only board members can see projects and bids.</Text>
      <NewProject open={adding} onOpenChange={setAdding} />
    </Stack>
  )
}

function NewProject({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const ready = title.trim().length > 0
  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent>
        <ModalHeader title="New project" description="Starts as Proposed. You can add the budget, lead and bids next." />
        <ModalBody>
          <Stack gap="md">
            <TextInput label="Project" placeholder="Repair the community dock" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
            <TextArea
              label="Description"
              optional
              rows={4}
              placeholder="What needs doing and why"
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Stack>
        </ModalBody>
        <ModalFooter>
          <ModalAction
            disabled={!ready}
            onAction={async () => {
              const id = await createProject(title.trim(), description.trim())
              location.href = projectHref(id)
            }}
          >
            Add project
          </ModalAction>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
