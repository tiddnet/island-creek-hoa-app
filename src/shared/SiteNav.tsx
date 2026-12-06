import { Inline } from "@/components/vita/layout"
import { Link } from "@/components/vita/link"
import { logOut } from "@/lib/auth"
import { useAccess } from "@/shared/SiteGate"

const base = import.meta.env.BASE_URL
const pages = [
  { id: "directory", href: "directory.html", label: "Directory", board: false },
  { id: "roll-call", href: "roll-call.html", label: "Roll call", board: false },
  { id: "projects", href: "projects.html", label: "Projects", board: true },
  { id: "library", href: "library.html", label: "Library", board: false },
  { id: "proxy", href: "proxy.html", label: "Proxies", board: false },
  { id: "settings", href: "settings.html", label: "Board settings", board: true },
  { id: "members", href: "members.html", label: "Members", board: true },
] as const

/** The pages of the app. Navigation, so Links, not Buttons. Board pages show only to board members. */
export function SiteNav({ current }: { current: (typeof pages)[number]["id"] }) {
  const access = useAccess()
  return (
    <Inline gap="lg" wrap className="no-print" role="navigation" aria-label="Pages">
      {pages.filter((p) => !p.board || access?.board).map((p) => (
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
