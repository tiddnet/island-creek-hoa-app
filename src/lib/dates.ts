/** "2026-12-05" -> "December 5, 2026", read as a local date. */
export function formatDay(d: string) {
  const [y, m, day] = d.split("-").map(Number)
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}
export const toIso = (d: Date) => d.toLocaleDateString("en-CA")
export const fromIso = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d) }
