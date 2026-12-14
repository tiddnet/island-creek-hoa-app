import { Inline } from "@/components/vita/layout"
import { Link } from "@/components/vita/link"
import { logOut } from "@/lib/auth"
import { useAccess, type Access } from "@/shared/SiteGate"

const base = import.meta.env.BASE_URL
const pages = [
  { id: "directory", href: "directory.html", label: "Directory", for: "member" },
  { id: "roll-call", href: "roll-call.html", label: "Roll call", for: "voter" },
  { id: "projects", href: "projects.html", label: "Projects", for: "staff" },
  { id: "library", href: "library.html", label: "Library", for: "member" },
  { id: "codes", href: "codes.html", label: "Pool code", for: "pool" },
  { id: "contractors", href: "contractors.html", label: "Contractors", for: "services" },
  { id: "proxy", href: "proxy.html", label: "Proxies", for: "voter" },
  { id: "settings", href: "settings.html", label: "Board settings", for: "board" },
  { id: "members", href: "members.html", label: "Members", for: "staff" },
] as const

/** Is this a member (board, property manager or owner), rather than maintenance or a rental company? */
const isMember = (a: Access | null) => !a || a.staff || a.owner

/** A Spencer's Cove member and nothing else: they see only the pool code. */
const coveOnly = (a: Access | null) => !!a && !!a.coveThrough && !a.staff && !a.owner && !a.maintenance && !a.rentalCompany

const shows = (f: (typeof pages)[number]["for"], a: Access | null) =>
  f === "pool" ||
  (f === "services" && !coveOnly(a)) ||
  (isMember(a) && (f === "member" || (f === "voter" ? !a || a.board || a.owner : f === "staff" ? a?.staff : a?.board)))

/**
 * The pages of the app. Navigation, so Links, not Buttons. Staff and board pages show only to those who can use them;
 * the property manager doesn't vote, so the roll call and proxies don't show for her. Maintenance and rental companies
 * see only the pool code and the contractors; Spencer's Cove members, only the pool code.
 */
export function SiteNav({ current }: { current: (typeof pages)[number]["id"] }) {
  const access = useAccess()
  return (
    <Inline gap="lg" wrap className="no-print" role="navigation" aria-label="Pages">
      {pages.filter((p) => shows(p.for, access)).map((p) => (
        <Link key={p.id} className="py-3" href={`${base}${p.href}`} aria-current={current === p.id ? "page" : undefined} inline={current === p.id}>
          {p.label}
        </Link>
      ))}
      {access && (
        <Link
          className="py-3"
          href={base}
          title={`Logged in as ${access.user.email}`}
          onClick={(e) => { e.preventDefault(); void logOut().then(() => location.assign(base)) }}
        >
          Log out
        </Link>
      )}
    </Inline>
  )
}
