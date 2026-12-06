import type { User } from "firebase/auth"
import { Button } from "@/components/vita/button"
import { EmptyState } from "@/components/vita/empty-state"
import { InlineLoading } from "@/components/vita/loading"
import { Lock_01 } from "@/components/vita/pictograms"
import { EmailLogin } from "@/shared/EmailLogin"
import { useUser, logOut } from "@/lib/auth"
import { useIsBoard } from "@/lib/projects"

/**
 * Board login: shows the login, or a "board members only" message, until a board member is logged in.
 * The rules enforce the same thing (isBoard() in firestore.rules); this only explains it.
 */
export function BoardGate({ what, verb = "see", children }: { what: string; verb?: string; children: (user: User) => React.ReactNode }) {
  const user = useUser()
  const board = useIsBoard(user)
  if (user === undefined || (user && board === undefined)) return <InlineLoading description="Checking login" />
  if (!user) return <EmailLogin title={`Log in to ${verb} ${what}`} intro={`Only board members can ${verb} ${what}. Enter your email and we'll send you a login link.`} />
  if (!board) {
    return (
      <EmptyState
        pictogram={Lock_01}
        title={`Only board members can ${verb} ${what}`}
        description={`${user.email} isn't on the board list. Ask a board member to add you on the Members page.`}
        action={<Button variant="secondary" onClick={() => logOut()}>Log out</Button>}
      />
    )
  }
  return <>{children(user)}</>
}
