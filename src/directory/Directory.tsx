import { useMemo, useState } from "react"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { MenuButton } from "@/components/vita/menu-button"
import { MenuItem, MenuSeparator } from "@/components/vita/menu"
import { Copy, Launch } from "@/components/vita/icons"
import { Text, } from "@/components/vita/text"
import { DataTable, type DataTableColumn } from "@/components/vita/data-table"
import { Search } from "@/components/vita/search"
import { HelperText } from "@/components/vita/helper-text"
import { InlineNotification, toast } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { useRoster, verifiedDate, type Lot } from "@/lib/meeting"
import { SiteNav } from "@/shared/SiteNav"
import { useSettings, calendarAddLinks } from "@/lib/settings"
import { useUser } from "@/lib/auth"
import { bridgeReady, shareCalendar, BridgeError } from "@/lib/bridge"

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
              <AddCalendar />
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

/**
 * Lets a member add the HOA calendar (owners' meetings) to their own calendar app. Shows once the board has pasted
 * the calendar's secret address in Board settings. Each app subscribes, so a changed meeting shows up by itself.
 */
function AddCalendar() {
  const { settings } = useSettings()
  const user = useUser()
  const feed = settings?.calendarFeed
  if (!feed) return null
  const links = calendarAddLinks(feed)
  const open = (url: string) => window.open(url, "_blank", "noopener")
  // Google Calendar needs the calendar shared with the member's Google account. The tab opens now, while the click
  // still counts, so the browser doesn't block it, and goes to Google once the calendar is shared.
  const google = async () => {
    if (!user) return
    const tab = window.open("", "_blank")
    if (tab) tab.opener = null
    try {
      const r = await shareCalendar(user)
      if (tab) tab.location.href = r.calendarUrl
      else location.assign(r.calendarUrl)
      toast({ kind: "success", title: "HOA calendar shared with you", subtitle: `In Google Calendar, signed in as ${r.email}, choose Add calendar.` })
    } catch (e) {
      tab?.close()
      // The bridge's reason (a setup step, or Google's answer) tells the board what to fix.
      toast({ kind: "error", title: "Couldn't share the calendar", subtitle: e instanceof BridgeError ? e.message : "Check your connection and try again." })
    }
  }
  const copy = () =>
    navigator.clipboard.writeText(feed).then(
      () => toast({ kind: "success", title: "Calendar address copied", subtitle: "Paste it where your calendar app asks to subscribe by URL." }),
      () => toast({ kind: "error", title: "Couldn't copy the address", subtitle: "Try again, or use one of the other options." }),
    )
  return (
    <Stack gap="sm">
      <Inline gap="md" wrap>
        <Text>Owners' meetings on your own calendar, updated when the board changes them.</Text>
        <MenuButton label="Add HOA calendar">
          {bridgeReady && user && <MenuItem icon={Launch} onSelect={() => void google()}>Google Calendar</MenuItem>}
          <MenuItem icon={Launch} onSelect={() => location.assign(links.apple)}>Apple Calendar</MenuItem>
          <MenuItem icon={Launch} onSelect={() => open(links.outlook)}>Outlook.com</MenuItem>
          <MenuItem icon={Launch} onSelect={() => open(links.outlookWork)}>Outlook for work or school</MenuItem>
          <MenuSeparator />
          <MenuItem icon={Copy} onSelect={() => void copy()}>Copy calendar address</MenuItem>
        </MenuButton>
      </Inline>
      <Text variant="footnote" tone="muted">
        Google Calendar: the calendar is shared with the email you log in here with{user?.email ? ` (${user.email})` : ""}, so
        sign in to Google with that account. The calendar address is for Island Creek owners. Please don't share it.
      </Text>
    </Stack>
  )
}
