import { createContext, useContext, useEffect } from "react"
import type { User } from "firebase/auth"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack, Inline } from "@/components/vita/layout"
import { Text } from "@/components/vita/text"
import { Button, ButtonSet } from "@/components/vita/button"
import { Link } from "@/components/vita/link"
import { EmptyState } from "@/components/vita/empty-state"
import { InlineNotification } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { Lock_01, Unlock_01 } from "@/components/vita/pictograms"
import { EmailLogin } from "@/shared/EmailLogin"
import { AskToLink } from "@/shared/AskToLink"
import { useUser, logOut } from "@/lib/auth"
import { useIsBoard, useIsManager, useIsMaintenance, useIsRentalCompany } from "@/lib/projects"
import { useMyMember, useMyCoveMembership, stampVisit } from "@/lib/members"

const base = import.meta.env.BASE_URL

/**
 * Who is looking at a member page. Only set inside SiteGate, once they're let in. `staff` is a board member or the
 * property manager: projects, bids, lot standing and the board's library folders. `board` alone: settings, proxies,
 * board membership, owner approvals, awards. `owner`: an owner the board approved, who can vote and file proxies.
 * `maintenance` and `rentalCompany` aren't members: they're let in only on the pool code and contractor pages
 * (SiteGate `services`). `coveMember` is a Spencer's Cove pool and marina member whose dues are marked up to date: let
 * in only on the pool code page (SiteGate `pool`).
 */
export type Access = {
  user: User; board: boolean; manager: boolean; staff: boolean; owner: boolean; maintenance: boolean; rentalCompany: boolean; coveMember: boolean
}
const AccessContext = createContext<Access | null>(null)
export const useAccess = () => useContext(AccessContext)

/**
 * Every page except the home page and bid pages is for members: board members, and owners the board has
 * confirmed on the Members page. This shows the login, or the ask to be confirmed, until then.
 * firestore.rules (isMember) and the bridge enforce the same thing; this only explains it.
 */
export function SiteGate({ services = false, pool = false, children }: { services?: boolean; pool?: boolean; children: React.ReactNode }) {
  const user = useUser()
  const board = useIsBoard(user)
  const manager = useIsManager(user)
  const maintenance = useIsMaintenance(user)
  const rentalCompany = useIsRentalCompany(user)
  const cove = useMyCoveMembership(user)
  const { member, error } = useMyMember(user)
  // For the board's "Last seen" on the Members page.
  useEffect(() => { if (user) stampVisit(user) }, [user])

  const checking = board === undefined || manager === undefined || maintenance === undefined || rentalCompany === undefined || cove === undefined
  if (user === undefined || (user && (checking || (!board && !manager && member === undefined && !error)))) {
    return <Outside><InlineLoading description="Checking login" /></Outside>
  }
  if (!user) {
    return (
      <Outside>
        <Stack gap="lg">
          <EmailLogin
            title="Log in to Island Creek HOA"
            intro="This site is for Island Creek owners and the board. Enter your email and we'll send you a login link. There's no password."
          />
          <Text variant="footnote" tone="muted">
            Vendors: open the bid link the board sent you. <Link href={base}>About Island Creek HOA</Link>
          </Text>
        </Stack>
      </Outside>
    )
  }
  const access: Access = {
    user, board: !!board, manager: !!manager, staff: !!(board || manager), owner: member?.status === "approved",
    maintenance: !!maintenance, rentalCompany: !!rentalCompany, coveMember: !!cove?.upToDate,
  }
  if (board || manager || member?.status === "approved" || (services && (maintenance || rentalCompany)) || (pool && cove?.upToDate)) {
    return <AccessContext.Provider value={access}>{children}</AccessContext.Provider>
  }
  // Maintenance and rental companies have two pages: the code and the contractors. Anywhere else, point them there.
  if (maintenance || rentalCompany) {
    return (
      <Outside>
        <EmptyState
          pictogram={Unlock_01}
          title="Your login opens the pool and marina code and the contractor list"
          description={`${user.email} is set up for the pool and marina code and the contractors' phone numbers. The rest of the site is for owners and the board.`}
          action={
            <ButtonSet>
              <Button asChild><Link href={`${base}codes.html`}>Open pool and marina code</Link></Button>
              <Button variant="secondary" asChild><Link href={`${base}contractors.html`}>Open contractors</Link></Button>
            </ButtonSet>
          }
        />
      </Outside>
    )
  }
  // Spencer's Cove members have one page, the code, and only while their dues are marked up to date.
  if (cove) {
    return (
      <Outside>
        {cove.upToDate ? (
          <EmptyState
            pictogram={Unlock_01}
            title="Your login opens the pool and marina code"
            description={`${user.email} is set up as a Spencer's Cove pool and marina member. The rest of the site is for Island Creek owners and the board.`}
            action={<Button asChild><Link href={`${base}codes.html`}>Open pool and marina code</Link></Button>}
          />
        ) : (
          <EmptyState
            pictogram={Lock_01}
            title="Your Spencer's Cove dues aren't marked up to date"
            description={`The pool and marina code opens for ${user.email} once the property manager marks your pool and marina dues as paid. Already paid? Ask the property manager to check.`}
            action={<Button variant="secondary" onClick={() => logOut()}>Log out</Button>}
          />
        )}
      </Outside>
    )
  }

  const loggedInAs = (
    <Inline justify="between" wrap>
      <Text tone="muted">Logged in as {user.email}</Text>
      <Button variant="ghost" size="sm" onClick={() => logOut()}>Log out</Button>
    </Inline>
  )
  if (error) {
    return (
      <Outside>
        <Stack gap="lg">
          {loggedInAs}
          <InlineNotification kind="error" title="Can't check your access." subtitle="Check your connection and reload the page." />
        </Stack>
      </Outside>
    )
  }
  if (member?.status === "declined" || member?.status === "blocked") {
    return (
      <Outside>
        <EmptyState
          pictogram={Lock_01}
          title="The board couldn't confirm you own a lot"
          description={`${user.email} can't open owner pages. Ask the Secretary to check your details.`}
          action={<Button variant="secondary" onClick={() => logOut()}>Log out</Button>}
        />
      </Outside>
    )
  }
  return (
    <Outside>
      <Stack gap="lg" className="max-w-2xl">
        {loggedInAs}
        <AskToLink
          key={member?.id ?? "new"}
          user={user}
          member={member ?? null}
          intro="Before you can see the directory, the roll call and the HOA's documents, a board member confirms that you own a lot in Island Creek. You only do this once."
        />
      </Stack>
    </Outside>
  )
}

/** The frame around the login and the ask: the site's name and a way back to the home page, nothing else. */
function Outside({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Island Creek HOA" actions={<Link className="py-3" href={base}>Home</Link>} />
      <Container className="py-5">{children}</Container>
    </>
  )
}
