import { useState } from "react"
import type { User } from "firebase/auth"
import { Stack } from "@/components/vita/layout"
import { Text } from "@/components/vita/text"
import { Button } from "@/components/vita/button"
import { TextInput, TextArea } from "@/components/vita/text-input"
import { MultiSelect } from "@/components/vita/dropdown"
import { InlineNotification } from "@/components/vita/notification"
import { requestAccess, updateRequest, type Member } from "@/lib/members"
import type { Lot } from "@/lib/meeting"

/**
 * An owner asks the board to confirm they own a lot; the board decides on the Members page.
 * With `lots` (someone who can already read the roster) they pick from the list. Without it (someone not
 * yet confirmed, who can't read the roster) they type their address, and the board links the lot.
 */
export function AskToLink({ user, member, lots, intro }: { user: User; member: Member | null; lots?: Lot[]; intro: string }) {
  const [name, setName] = useState(member?.name ?? "")
  const [claimed, setClaimed] = useState<string[]>(member?.lotsClaimed ?? [])
  const [note, setNote] = useState(member?.note ?? "")
  const typed = (claimed[0] ?? "").trim()
  const lotsOk = lots ? claimed.length > 0 && claimed.length <= 4 : typed.length > 3
  const send = lots ? claimed : [typed]
  const unchanged = !!member && name.trim() === member.name && note.trim() === (member.note ?? "") && send.join() === (member.lotsClaimed ?? []).join()
  const ready = name.trim().length > 1 && lotsOk && !unchanged

  return (
    <Stack gap="md">
      {member ? (
        <InlineNotification
          kind="info"
          title="Waiting for the board to confirm you."
          subtitle="A board member checks that you own the lot. You can come back here any time; nothing else to do until then."
        />
      ) : (
        <Text>{intro}</Text>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput label="Your full name" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        {lots ? (
          <MultiSelect
            label="Your lot"
            items={lots.map((l) => ({ value: l.address, label: l.address }))}
            value={claimed}
            onValueChange={setClaimed}
          />
        ) : (
          <TextInput
            label="Your lot's address"
            autoComplete="street-address"
            maxLength={120}
            helperText="Own more than one lot? Add the others below."
            value={claimed[0] ?? ""}
            onChange={(e) => setClaimed([e.target.value])}
          />
        )}
      </div>
      <TextArea
        label="Anything the board should know"
        optional
        rows={2}
        maxLength={500}
        placeholder="I co-own this lot with my spouse"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div>
        <Button
          variant={member ? "secondary" : "primary"}
          disabled={!ready}
          feedback={{ loading: "Sending", success: member ? "Updated" : "Sent", error: "Not sent" }}
          onAction={() => (member ? updateRequest(member.id, name.trim(), send, note.trim()) : requestAccess(user, name.trim(), send, note.trim()))}
        >
          {member ? "Update request" : "Ask the board to confirm me"}
        </Button>
      </div>
    </Stack>
  )
}
