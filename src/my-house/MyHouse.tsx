import { useState } from "react"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack } from "@/components/vita/layout"
import { Dropdown } from "@/components/vita/dropdown"
import { Link } from "@/components/vita/link"
import { InlineNotification } from "@/components/vita/notification"
import { useAccess } from "@/shared/SiteGate"
import { useMyMember } from "@/lib/members"
import { houseApi } from "@/lib/house"
import { HouseEditor } from "./HouseEditor"

const base = import.meta.env.BASE_URL

export function MyHouse() {
  const access = useAccess()
  const { member } = useMyMember(access?.user)
  const lots = member?.status === "approved" ? member.lots ?? [] : []
  const [chosen, setChosen] = useState("")
  const lot = lots.includes(chosen) ? chosen : lots[0]

  return (
    <>
      <PageHeader title="My house" description="What the public sees about your house" actions={<Link href={`${base}directory.html`}>Back to directory</Link>} />
      <Container className="py-5">
        <Stack gap="xl">
          {!lot ? (
            <InlineNotification kind="info" title="No lot is linked to your login." subtitle="Ask the board to link your lot on the Members page." />
          ) : (
            <>
              {lots.length > 1 && (
                <Dropdown label="Lot" items={lots.map((l) => ({ value: l, label: l }))} value={lot} onValueChange={setChosen} />
              )}
              <HouseEditor key={lot} lot={lot} api={houseApi} />
            </>
          )}
        </Stack>
      </Container>
    </>
  )
}
