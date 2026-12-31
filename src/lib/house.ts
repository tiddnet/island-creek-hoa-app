/**
 * What an owner publishes on the public neighborhood site (ADR 0002). `lot` is the lot's address.
 *
 * - reviewVault/{lot}/items/{id}: every stored guest review, written by scripts, read by that lot's owners.
 * - houses/{lot}/reviews/{id}: published copies. Anyone can read them; the rules only allow exact copies.
 * - houses/{lot}/photos/{1..12}: small JPEGs kept in the document (Cloud Storage needs the paid plan).
 */
import { collection, deleteDoc, doc, getDocs, setDoc } from "firebase/firestore"
import { db } from "@/lib/firebase"

export type Review = { id: string; who: string; rating: number; date: string; text: string; source: string }
export type Photo = { id: string; src: string; caption: string; createdAt: number }

/** The public site is read without logging in and shares the free quota with this portal, so photos are capped. */
export const PHOTO_SLOTS = 12
const MAX_SRC = 100_000

const list = async <T,>(...path: [string, string, string]) =>
  (await getDocs(collection(db, ...path))).docs.map((d) => ({ ...d.data(), id: d.id }) as T)

export const houseApi = {
  stored: (lot: string) => list<Review>("reviewVault", lot, "items"),
  published: (lot: string) => list<Review>("houses", lot, "reviews"),
  photos: async (lot: string) => (await list<Photo>("houses", lot, "photos")).sort((a, b) => a.createdAt - b.createdAt),
  publish: (lot: string, { id, ...data }: Review) => setDoc(doc(db, "houses", lot, "reviews", id), data),
  unpublish: (lot: string, id: string) => deleteDoc(doc(db, "houses", lot, "reviews", id)),
  addPhoto: async (lot: string, slot: string, file: File, caption: string): Promise<Photo> => {
    const data = { src: await shrink(file), caption, createdAt: Date.now() }
    await setDoc(doc(db, "houses", lot, "photos", slot), data)
    return { id: slot, ...data }
  },
  deletePhoto: (lot: string, id: string) => deleteDoc(doc(db, "houses", lot, "photos", id)),
}
export type HouseApi = typeof houseApi

/** Shrinks in the browser until it fits. Re-encoding also drops EXIF data, including location. */
export async function shrink(file: File) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  for (const [edge, quality] of [[1200, 0.7], [1000, 0.62], [900, 0.55], [720, 0.5], [560, 0.45]]) {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) })
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const src = canvas.toDataURL("image/jpeg", quality)
    if (src.length < MAX_SRC) return src
  }
  throw new Error("too large")
}
