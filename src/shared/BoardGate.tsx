import type { User } from "firebase/auth"
import { Button } from "@/components/vita/button"
import { EmptyState } from "@/components/vita/empty-state"
import { InlineLoading } from "@/components/vita/loading"
import { Lock_01 } from "@/components/vita/pictograms"
import { logOut } from "@/lib/auth"
import { useAccess } from "@/shared/SiteGate"

/**
 * Board pages and parts of pages, inside SiteGate (so the person is logged in and a member). With `staff`, the
 * property manager is let in too. The rules enforce the same thing (isBoard() / isStaff() in firestore.rules);
 * this only explains it.
 */
export function BoardGate({ what, verb = "see", staff = false, children }: { what: string; verb?: string; staff?: boolean; children: (user: User) => React.ReactNode }) {
  const access = useAccess()
  if (!access) return <InlineLoading description="Checking login" />
  if (!(staff ? access.staff : access.board)) {
    return (
      <EmptyState
        pictogram={Lock_01}
        title={staff ? `Only the board and the property manager can ${verb} ${what}` : `Only board members can ${verb} ${what}`}
        description={`${access.user.email} isn't on the board list. Ask a board member to add you on the Members page.`}
        action={<Button variant="secondary" onClick={() => logOut()}>Log out</Button>}
      />
    )
  }
  return <>{children(access.user)}</>
}
