import { useState } from "react"
import type { User } from "firebase/auth"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { Text } from "@/components/vita/text"
import { Button } from "@/components/vita/button"
import { Link } from "@/components/vita/link"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/vita/tabs"
import { DataTable, type DataTableColumn } from "@/components/vita/data-table"
import { EmptyState } from "@/components/vita/empty-state"
import { InlineNotification, toast } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { FileUploader, type UploadFile } from "@/components/vita/file-uploader"
import { Library as LibraryPictogram, Folder, Lock_01 } from "@/components/vita/pictograms"
import { SiteNav } from "@/shared/SiteNav"
import { EmailLogin } from "@/shared/EmailLogin"
import { useUser, logOut } from "@/lib/auth"
import { useAccess } from "@/shared/SiteGate"
import {
  bridgeReady, useLibrary, uploadToLibrary, openLibraryFile, pdfProblem, MAX_PDF_MB, UPLOAD_ACCEPT, UPLOAD_KINDS, BridgeError,
  type FolderKey, type LibraryFile,
} from "@/lib/bridge"

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/**
 * The HOA's files, kept in the HOA Google account's Drive. Governing documents are for members; the rest is for the
 * board and the property manager (isStaff in apps-script/Code.gs).
 */
export function Library() {
  const user = useUser()
  const access = useAccess()
  const board = access ? access.staff : user === null ? false : undefined

  return (
    <>
      <PageHeader title="Library" description="Governing documents, minutes, vendor quotes and project files, kept in the HOA's Google Drive." actions={<SiteNav current="library" />} />
      <Container className="py-5">
        {!bridgeReady ? (
          <EmptyState
            size="lg"
            pictogram={LibraryPictogram}
            title="The library isn't connected yet"
            description="A board member needs to connect the HOA Google account. The steps are in apps-script/README.md."
          />
        ) : (
          <Tabs defaultValue="governing">
            <Stack gap="lg">
              <TabsList aria-label="Folders">
                <TabsTrigger value="governing">Governing documents</TabsTrigger>
                <TabsTrigger value="minutes">Minutes</TabsTrigger>
                <TabsTrigger value="quotes">Vendor quotes</TabsTrigger>
                <TabsTrigger value="projects">Project files</TabsTrigger>
              </TabsList>
              <TabsContent value="governing">
                <FolderView folder="governing" user={user} board={board} />
              </TabsContent>
              <TabsContent value="minutes">
                <BoardOnly user={user} board={board}>{(u) => <FolderView folder="minutes" user={u} board />}</BoardOnly>
              </TabsContent>
              <TabsContent value="quotes">
                <BoardOnly user={user} board={board}>{(u) => <FolderView folder="quotes" user={u} board />}</BoardOnly>
              </TabsContent>
              <TabsContent value="projects">
                <BoardOnly user={user} board={board}>{(u) => <FolderView folder="projects" user={u} board />}</BoardOnly>
              </TabsContent>
            </Stack>
          </Tabs>
        )}
      </Container>
    </>
  )
}

function BoardOnly({ user, board, children }: { user: User | null | undefined; board: boolean | undefined; children: (u: User) => React.ReactNode }) {
  if (user === undefined || (user && board === undefined)) return <InlineLoading description="Loading" />
  if (!user) return <EmailLogin title="Log in to see this folder" intro="Minutes, vendor quotes and project files are for board members. Enter your email and we'll send you a login link." />
  if (!board) {
    return (
      <EmptyState
        pictogram={Lock_01}
        title="This folder is for the board"
        description={`${user.email} isn't on the board list. Minutes, vendor quotes and project files are for board members and the property manager.`}
        action={<Button variant="secondary" onClick={() => logOut()}>Log out</Button>}
      />
    )
  }
  return <>{children(user)}</>
}

const folderLabel: Record<FolderKey, string> = {
  governing: "Governing documents",
  minutes: "Minutes",
  quotes: "Vendor quotes and proposals",
  projects: "Project files",
}

const emptyCopy: Record<FolderKey, { title: string; description: string }> = {
  governing: { title: "No governing documents yet", description: "Add the bylaws, the Declaration and the Articles of Incorporation as PDFs so every confirmed owner can read them." },
  minutes: { title: "No minutes yet", description: "Add approved minutes as PDFs. Only board members and the property manager can see this folder." },
  quotes: { title: "No vendor quotes yet", description: "Quotes vendors upload on a bid page appear here, in a folder for each project. Add proposals that came by email or mail." },
  projects: { title: "No project files yet", description: "Add contracts, plans and other project paperwork as PDFs. Only board members and the property manager can see this folder." },
}

function FolderView({ folder, user, board }: { folder: FolderKey; user: User | null | undefined; board: boolean | undefined }) {
  const { files, error, reload } = useLibrary(folder, user, true)
  const [opening, setOpening] = useState<string | null>(null)
  const [openFailed, setOpenFailed] = useState(false)

  // An older copy of the script doesn't know a new folder ("bad-request"); setup creates it.
  const setupNeeded = error?.code === "not-set-up" || error?.code === "bad-request"
  if (error) {
    return (
      <InlineNotification
        kind="error"
        title={setupNeeded ? "This folder isn't set up yet." : "Can't load this folder."}
        subtitle={setupNeeded ? "Update the HOA's Apps Script project and run setup again, as apps-script/README.md describes." : "Check your connection and reload the page."}
      />
    )
  }
  if (!files) return <InlineLoading description="Loading files" />

  const open = (f: LibraryFile) => {
    if (!user) return
    setOpening(f.id)
    setOpenFailed(false)
    openLibraryFile(f.id, user).catch(() => setOpenFailed(true)).finally(() => setOpening(null))
  }

  const columns: DataTableColumn<LibraryFile>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      cell: (f) =>
        f.url ? (
          <Link href={f.url} external className="whitespace-normal break-words">{f.name}</Link>
        ) : (
          <Inline gap="sm">
            <Link href="#" className="block whitespace-normal break-words" onClick={(e) => { e.preventDefault(); open(f) }}>{f.name}</Link>
            {opening === f.id && <InlineLoading description="Opening" />}
          </Inline>
        ),
    },
    ...(folder === "quotes" || folder === "projects" ? [{ key: "group", header: "Project", sortable: true, cell: (f: LibraryFile) => f.group || "—" }] : []),
    { key: "updated", header: "Updated", sortable: true, cell: (f) => shortDate(f.updated) },
    { key: "size", header: "Size", align: "end", sortable: true, sortValue: (f) => f.size, cell: (f) => (f.size ? fileSize(f.size) : "—") },
  ]

  const canAdd = board === true && user

  return (
    <Stack gap="lg">
      {openFailed && <InlineNotification kind="error" title="Couldn't open that file." subtitle="Check your connection and try again." />}
      {canAdd && <AddPdf folder={folder} user={user} onAdded={reload} />}
      <DataTable
        label={folderLabel[folder]}
        columns={columns}
        rows={files}
        emptyState={<EmptyState size="sm" pictogram={Folder} title={emptyCopy[folder].title} description={emptyCopy[folder].description} />}
      />
    </Stack>
  )
}

function AddPdf({ folder, user, onAdded }: { folder: FolderKey; user: User; onAdded: () => void }) {
  const [uploads, setUploads] = useState<UploadFile[]>([])
  const update = (id: string, patch: Partial<UploadFile>) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...patch } : x)))

  const add = (picked: File[]) => {
    for (const file of picked) {
      const id = crypto.randomUUID()
      const problem = pdfProblem(file)
      setUploads((u) => [...u, { id, name: file.name, status: problem ? "error" : "uploading", error: problem ?? undefined }])
      if (problem) continue
      uploadToLibrary(folder, file, user).then(
        (r) => {
          setUploads((u) => u.filter((x) => x.id !== id))
          toast({ kind: "success", title: `${r.name} added`, subtitle: folder === "governing" ? "Owners the board has confirmed can read it." : "Only board members and the property manager can see it." })
          onAdded()
        },
        (e) => update(id, { status: "error", error: e instanceof BridgeError && e.code !== "failed" ? e.message : "The upload didn't finish. Check your connection and try again." }),
      )
    }
  }

  return (
    <FileUploader
      variant="button"
      label="Add a file"
      description={`${UPLOAD_KINDS}, up to ${MAX_PDF_MB} MB.${folder === "governing" ? " Owners the board has confirmed can read files in this folder." : ""}`}
      accept={UPLOAD_ACCEPT}
      maxSizeMb={MAX_PDF_MB}
      files={uploads}
      onFilesAdded={add}
      onRemove={(id) => setUploads((u) => u.filter((x) => x.id !== id))}
    />
  )
}
