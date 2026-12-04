import { Inline } from "@/components/vita/layout"
import { Link } from "@/components/vita/link"

const base = import.meta.env.BASE_URL

/** The two pages of the app. Navigation, so Links, not Buttons. */
export function SiteNav({ current }: { current: "directory" | "roll-call" }) {
  return (
    <Inline gap="lg" className="no-print" role="navigation" aria-label="Pages">
      <Link className="py-3" href={`${base}index.html`} aria-current={current === "directory" ? "page" : undefined} inline={current === "directory"}>
        Directory
      </Link>
      <Link className="py-3" href={`${base}roll-call.html`} aria-current={current === "roll-call" ? "page" : undefined} inline={current === "roll-call"}>
        Roll call
      </Link>
    </Inline>
  )
}
