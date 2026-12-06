import { useRef, useState } from "react"
import { FileUploader, type UploadFile } from "@/components/vita/file-uploader"
import { pdfProblem, MAX_PDF_MB, UPLOAD_ACCEPT, UPLOAD_KINDS, BridgeError } from "@/lib/bridge"
import type { QuoteFile } from "@/lib/projects"

/** At most this many files per bid (firestore.rules checks the same). */
export const MAX_QUOTE_FILES = 10

/**
 * A bid's written quote, as one or more files (a vendor may quote plaster and tile separately). Each file uploads
 * to the HOA's Google Drive as soon as it's picked; removing one takes it off the bid (the copy stays in the Library).
 */
export function QuoteFiles({ files, onChange, upload, onBusy, description }: {
  files: QuoteFile[]
  onChange: (files: QuoteFile[]) => void
  upload: (file: File) => Promise<QuoteFile>
  onBusy?: (busy: boolean) => void
  description: string
}) {
  const [pending, setPending] = useState<UploadFile[]>([])
  // Uploads finish in any order; each adds to the list as it is at that moment, not as it was when picked.
  const filesRef = useRef(files)
  filesRef.current = files
  const update = (id: string, patch: Partial<UploadFile> | null) =>
    setPending((p) => {
      const next = patch ? p.map((x) => (x.id === id ? { ...x, ...patch } : x)) : p.filter((x) => x.id !== id)
      onBusy?.(next.some((x) => x.status === "uploading"))
      return next
    })

  const add = (picked: File[]) => {
    let room = MAX_QUOTE_FILES - files.length - pending.filter((p) => p.status === "uploading").length
    for (const file of picked) {
      const id = crypto.randomUUID()
      const problem = room <= 0 ? `A bid can have up to ${MAX_QUOTE_FILES} files.` : pdfProblem(file)
      setPending((p) => [...p, { id, name: file.name, status: problem ? "error" : "uploading", error: problem ?? undefined }])
      if (problem) continue
      room--
      onBusy?.(true)
      upload(file).then(
        (r) => {
          update(id, null)
          filesRef.current = [...filesRef.current, r]
          onChange(filesRef.current)
        },
        (e) => update(id, { status: "error", error: e instanceof BridgeError && e.code !== "failed" ? e.message : "The upload didn't finish. Check your connection and try again." }),
      )
    }
  }
  return (
    <FileUploader
      variant="button"
      multiple
      label="Written quote"
      description={`${description} ${UPLOAD_KINDS}, up to ${MAX_PDF_MB} MB each.`}
      accept={UPLOAD_ACCEPT}
      maxSizeMb={MAX_PDF_MB}
      files={[...files.map((f): UploadFile => ({ id: f.id, name: f.name, status: "complete" })), ...pending]}
      onFilesAdded={add}
      onRemove={(id) => (files.some((f) => f.id === id) ? onChange(files.filter((f) => f.id !== id)) : update(id, null))}
    />
  )
}
