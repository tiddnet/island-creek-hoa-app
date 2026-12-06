import { Inline } from "@/components/vita/layout"
import { Link } from "@/components/vita/link"

const base = import.meta.env.BASE_URL
const pages = [
  { id: "directory", href: "index.html", label: "Directory" },
  { id: "roll-call", href: "roll-call.html", label: "Roll call" },
  { id: "projects", href: "projects.html", label: "Projects" },
  { id: "library", href: "library.html", label: "Library" },
  { id: "proxy", href: "proxy.html", label: "Proxies" },
  { id: "settings", href: "settings.html", label: "Board settings" },
  { id: "members", href: "members.html", label: "Members" },
] as const

/** The pages of the app. Navigation, so Links, not Buttons. */
export function SiteNav({ current }: { current: (typeof pages)[number]["id"] }) {
  return (
    <Inline gap="lg" wrap className="no-print" role="navigation" aria-label="Pages">
      {pages.map((p) => (
        <Link key={p.id} className="py-3" href={`${base}${p.href}`} aria-current={current === p.id ? "page" : undefined} inline={current === p.id}>
          {p.label}
        </Link>
      ))}
    </Inline>
  )
}
