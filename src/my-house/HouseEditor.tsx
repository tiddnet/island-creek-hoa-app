import { useCallback, useEffect, useRef, useState } from "react"
import { Stack, Inline } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Button } from "@/components/vita/button"
import { TextInput } from "@/components/vita/text-input"
import { FileUploader, type UploadFile } from "@/components/vita/file-uploader"
import { TileSet, TileSetItem } from "@/components/vita/tile"
import { InlineNotification, toast } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { ConfirmModal } from "@/components/vita/modal"
import { PHOTO_SLOTS, type HouseApi, type Photo, type Review } from "@/lib/house"

type Data = { stored: Review[]; published: Review[]; photos: Photo[] }

/** One lot's public reviews and photos. Mount with `key={lot}` so nothing carries over between lots. */
export function HouseEditor({ lot, api }: { lot: string; api: HouseApi }) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState("")
  const [picked, setPicked] = useState<(UploadFile & { file: File })[]>([])
  const [caption, setCaption] = useState("")
  const [removing, setRemoving] = useState<string | null>(null)
  const nextId = useRef(0)

  const load = useCallback(async () => {
    const [stored, published, photos] = await Promise.all([api.stored(lot), api.published(lot), api.photos(lot)])
    setData({ stored: stored.sort((a, b) => b.date.localeCompare(a.date)), published, photos })
  }, [api, lot])
  useEffect(() => { load().catch(() => setError("Can't load this lot. Check your connection and reload the page.")) }, [load])

  // Saves patch what's on screen. Reading every photo again after each one would spend the free quota.
  const patch = (change: (d: Data) => Partial<Data>) => setData((d) => d && { ...d, ...change(d) })
  const publish = async (r: Review) => {
    await api.publish(lot, r)
    patch((d) => ({ published: [...d.published.filter((p) => p.id !== r.id), r] }))
  }
  const unpublish = async (id: string) => {
    await api.unpublish(lot, id)
    patch((d) => ({ published: d.published.filter((p) => p.id !== id) }))
  }

  const act = async (name: string, work: () => Promise<unknown>, done: string) => {
    setBusy(name)
    setError("")
    try {
      await work()
      toast({ kind: "success", title: done })
    } catch {
      setError("That didn't save. Check your connection and try again.")
      await load().catch(() => {})
    }
    setBusy("")
  }

  if (!data) {
    return error ? <InlineNotification kind="error" title={error} /> : <InlineLoading description="Loading your house" />
  }

  const live = new Set(data.published.map((r) => r.id))
  const unpublished = data.stored.filter((r) => !live.has(r.id))
  // A published copy stays listed, and removable, even if its stored original is gone.
  const kept = new Set(data.stored.map((r) => r.id))
  const reviews = [...data.stored, ...data.published.filter((r) => !kept.has(r.id))]
  const used = new Set(data.photos.map((p) => p.id))
  const free = Array.from({ length: PHOTO_SLOTS }, (_, i) => String(i + 1)).filter((s) => !used.has(s))

  const upload = () =>
    act("upload", async () => {
      for (const [i, p] of picked.entries()) {
        const photo = await api.addPhoto(lot, free[i], p.file, caption.trim())
        patch((d) => ({ photos: [...d.photos, photo] }))
        setPicked((all) => all.filter((x) => x.id !== p.id))
      }
      setCaption("")
    }, "Photos published")

  return (
    <Stack gap="2xl">
      {error && <InlineNotification kind="error" title={error} />}
      <Stack gap="md">
        <Heading level={2}>Photos</Heading>
        <Text tone="muted">
          Anyone can see these. Upload only photos you took or may use, and ask anyone recognizable first. Location data is removed. Up to {PHOTO_SLOTS} per lot.
        </Text>
        {free.length > 0 && (
          <Stack gap="md" align="start">
            <FileUploader
              label="Add photos"
              accept="image/jpeg,image/png"
              description="JPG or PNG"
              files={picked}
              onFilesAdded={(files) => {
                // Dropped files skip `accept`, so check the type here.
                const ok = files.filter((f) => f.type === "image/jpeg" || f.type === "image/png")
                setError(ok.length < files.length ? "Only JPG and PNG photos work. Export the others as JPG and add them again." : "")
                setPicked((all) => [...all, ...ok.map((file) => ({ id: String(nextId.current++), name: file.name, status: "complete" as const, file }))].slice(0, free.length))
              }}
              onRemove={(id) => setPicked((all) => all.filter((p) => p.id !== id))}
              disabled={busy === "upload"}
            />
            <TextInput label="Caption" maxLength={120} value={caption} onChange={(e) => setCaption(e.target.value)} />
            <Button onClick={upload} disabled={picked.length === 0} loading={busy === "upload"}>Publish photos</Button>
          </Stack>
        )}
        {data.photos.length > 0 && (
          <TileSet columns={3}>
            {data.photos.map((p) => (
              <TileSetItem key={p.id}>
                <img src={p.src} alt={p.caption || "Photo of this house"} />
                <Inline justify="between">
                  <Text variant="footnote">{p.caption}</Text>
                  <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(p.id)}>Delete</Button>
                </Inline>
              </TileSetItem>
            ))}
          </TileSet>
        )}
      </Stack>

      <Stack gap="md">
        <Heading level={2}>Guest reviews</Heading>
        <Text tone="muted">These were stored from your listings on obx.deals. Published ones show on your house page with the guest's name. Text can't be edited.</Text>
        {reviews.length === 0 && <Text tone="muted">No stored reviews for this lot.</Text>}
        {unpublished.length > 1 && (
          <Inline>
            <Button variant="secondary" loading={busy === "all"} onClick={() => act("all", async () => { for (const r of unpublished) await publish(r) }, "Reviews published")}>
              Publish all {unpublished.length}
            </Button>
          </Inline>
        )}
        {reviews.length > 0 && (
          <TileSet columns={1}>
            {reviews.map((r) => (
              <TileSetItem key={r.id}>
                <Text variant="footnote" tone="muted">{[r.rating ? `${r.rating} of 5` : null, r.who, r.date, r.source].filter(Boolean).join(" · ")}</Text>
                <Text>{r.text || "Rating only"}</Text>
                <Inline>
                  <Button
                    size="sm"
                    variant={live.has(r.id) ? "ghost" : "tertiary"}
                    loading={busy === r.id}
                    disabled={busy === "all"}
                    onClick={() => live.has(r.id)
                      ? act(r.id, () => unpublish(r.id), "Review removed")
                      : act(r.id, () => publish(r), "Review published")}
                  >
                    {live.has(r.id) ? "Remove from site" : "Publish"}
                  </Button>
                </Inline>
              </TileSetItem>
            ))}
          </TileSet>
        )}
      </Stack>

      <ConfirmModal
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Delete photo?"
        description="It comes off the public site and can't be restored."
        confirmLabel="Delete photo"
        danger
        onConfirm={() => { if (removing) void act("delete", async () => { await api.deletePhoto(lot, removing); patch((d) => ({ photos: d.photos.filter((p) => p.id !== removing) })) }, "Photo deleted") }}
      />
    </Stack>
  )
}
