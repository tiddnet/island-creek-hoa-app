import { Container, Stack } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Button } from "@/components/vita/button"
import { Link } from "@/components/vita/link"
import { TileSet, TileSetItem } from "@/components/vita/tile"
import { Pictogram } from "@/components/vita/pictogram"
import { HomeFront } from "@/components/vita/pictograms"
import { useUser } from "@/lib/auth"

const base = import.meta.env.BASE_URL

/**
 * The only public page. It says what the HOA is and where to log in, and holds no owner data: everything
 * else is behind login, and the data itself is protected by firestore.rules, not by this page.
 */
export function Landing() {
  const user = useUser()

  return (
    <Container width="readable" className="py-16">
      <Stack gap="2xl">
        <Stack gap="lg" align="start">
          <Pictogram as={HomeFront} size="xl" />
          <Stack gap="sm">
            <Text variant="display" as="h1">Island Creek HOA</Text>
            <Text variant="body-lg" tone="muted">
              The homeowners' association for Island Creek Ct and Island Creek Dr in Avon, North Carolina.
            </Text>
          </Stack>
          <Button size="lg" asChild>
            <Link href={`${base}directory.html`}>{user ? "Open the owners' site" : "Log in"}</Link>
          </Button>
        </Stack>

        <Stack gap="md">
          <Heading level={2}>For owners</Heading>
          <Text>Log in with your email to reach the HOA's tools. The first time, a board member confirms that you own a lot.</Text>
          <TileSet columns={3}>
            <TileSetItem href={`${base}roll-call.html`}>
              <Text variant="headline">Meetings</Text>
              <Text tone="muted">Roll call, quorum, motions and votes, live at the meeting.</Text>
            </TileSetItem>
            <TileSetItem href={`${base}proxy.html`}>
              <Text variant="headline">Proxies</Text>
              <Text tone="muted">Can't make a meeting? Give another owner or the Secretary your proxy.</Text>
            </TileSetItem>
            <TileSetItem href={`${base}library.html`}>
              <Text variant="headline">Library</Text>
              <Text tone="muted">The bylaws, the Declaration and the HOA's other governing documents.</Text>
            </TileSetItem>
          </TileSet>
        </Stack>

        <Stack gap="sm">
          <Heading level={2}>For vendors</Heading>
          <Text>
            Asked to bid on a project? Open the bid link the board sent you. You log in there with your work email to see the scope and send your bid.
          </Text>
        </Stack>

        <Text variant="footnote" tone="muted">
          Owner names, meeting records and HOA documents are shown only to owners the board has confirmed and to board members.
        </Text>
      </Stack>
    </Container>
  )
}
