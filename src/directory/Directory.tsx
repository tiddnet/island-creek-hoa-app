import { useMemo, useState } from "react"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack } from "@/components/vita/layout"
import { Text, } from "@/components/vita/text"
import { DataTable, type DataTableColumn } from "@/components/vita/data-table"
import { Search } from "@/components/vita/search"
import { HelperText } from "@/components/vita/helper-text"
import { InlineNotification } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { useRoster, verifiedDate, type Lot } from "@/lib/meeting"
import { SiteNav } from "@/shared/SiteNav"

type Row = Lot & { id: string }

const Wrap = ({ children }: { children: string }) => <span className="block whitespace-normal break-words">{children}</span>

const columns: DataTableColumn<Row>[] = [
  { key: "address", header: "Address", sortable: true, sortValue: (r) => r.order },
  // DataTable's phone card view truncates values with an ellipsis; a block that wraps keeps full names readable.
  { key: "owner", header: "Owner", sortable: true, cell: (r) => <Wrap>{r.owner}</Wrap> },
  { key: "house", header: "House", sortable: true, cell: (r) => <Wrap>{r.house || "—"}</Wrap>, sortValue: (r) => r.house ?? "" },
]

function formatDay(d: string) {
  const [y, m, day] = d.split("-").map(Number)
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}

export function Directory() {
  const { lots, error } = useRoster()
  const [q, setQ] = useState("")

  const rows: Row[] = useMemo(() => {
    const all = (lots ?? []).map((l) => ({ ...l, id: l.address }))
    const needle = q.trim().toLowerCase()
    return needle ? all.filter((r) => [r.address, r.owner, r.house ?? ""].some((v) => v.toLowerCase().includes(needle))) : all
  }, [lots, q])

  const verified = lots ? verifiedDate(lots) : null

  return (
    <>
      <PageHeader
        title="Island Creek HOA"
        description="Island Creek Ct and Island Creek Dr, Avon NC. Listed north to south."
        actions={<SiteNav current="directory" />}
      />
      <Container className="py-5">
        <Stack gap="lg">
          {error ? (
            <InlineNotification kind="error" title="Can't load the directory." subtitle="Check your connection and reload the page." />
          ) : !lots ? (
            <InlineLoading description="Loading lots" />
          ) : (
            <>
              <HelperText>
                {verified
                  ? `Lot list verified against Dare County records on ${formatDay(verified)}.`
                  : "Lot list verification date not recorded."}
              </HelperText>
              <DataTable
                label="Lots"
                columns={columns}
                rows={rows}
                toolbar={<Search label="Search lots" placeholder="Search address, owner or house" value={q} onValueChange={setQ} />}
                emptyState={<Text tone="muted">{lots.length === 0 ? "No lots yet." : "No lots match that search."}</Text>}
              />
              <Text variant="footnote" tone="muted">
                Owner names come from Dare County's public tax parcel records. House is the short-term-rental name where the lot
                is listed with a property manager. It is blank where the lot is owner-occupied, self-managed, or not confidently matched.
              </Text>
            </>
          )}
        </Stack>
      </Container>
    </>
  )
}
