import { useState } from "react"
import { PageHeader } from "@/components/vita/page-header"
import { Container, Stack } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { Toggle } from "@/components/vita/toggle"
import { DatePicker } from "@/components/vita/date-picker"
import { TextInput } from "@/components/vita/text-input"
import { Button } from "@/components/vita/button"
import { ContainedList, ContainedListItem } from "@/components/vita/contained-list"
import { InlineNotification } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { ConfirmModal } from "@/components/vita/modal"
import { usePhone } from "@/components/vita/hooks/use-media"
import { Document } from "@/components/vita/icons"
import { SiteNav } from "@/shared/SiteNav"
import { BoardGate } from "@/shared/BoardGate"
import { useSettings, setElectronicProxies, setNextMeeting, addAgendaItem, removeAgendaItem, PROXY_AMENDMENT, type AgendaItem } from "@/lib/settings"
import { fromIso, toIso } from "@/lib/dates"

/** Board only: everyone can read the settings (owners need the meeting and agenda), only the board changes them. */
export function Settings() {
  return (
    <>
      <PageHeader title="Board settings" actions={<SiteNav current="settings" />} />
      <Container className="py-5">
        <BoardGate what="board settings">{() => <SettingsBody />}</BoardGate>
      </Container>
    </>
  )
}

function SettingsBody() {
  const { settings, error } = useSettings()
  const phone = usePhone()
  const [text, setText] = useState("")
  const [removing, setRemoving] = useState<AgendaItem | null>(null)
  const [pendingDate, setPendingDate] = useState<string | null>(null)

  if (error) return <InlineNotification kind="error" title="Can't reach board settings." subtitle="Check your connection and reload the page." />
  if (!settings) return <InlineLoading description="Loading board settings" />
  const agenda = settings.agenda ?? []

  return (
    <>
      <Stack gap="2xl">
        <Stack gap="md">
          <Heading level={2}>Next owners' meeting</Heading>
          <Text tone="muted">Owners filing a directed proxy choose their vote on each agenda item. Post the agenda before the meeting notice goes out.</Text>
          <div className="max-w-80">
            <DatePicker
              label="Meeting date"
              minDate={new Date()}
              value={settings.nextMeeting ? fromIso(settings.nextMeeting) : undefined}
              onValueChange={(d) => {
                if (!d) return
                const iso = toIso(d)
                if (iso === settings.nextMeeting) return
                // Changing the date starts a fresh agenda, so ask first when there is one.
                if (agenda.length > 0) setPendingDate(iso)
                else setNextMeeting(iso)
              }}
            />
          </div>
          {settings.nextMeeting && (
            <>
              <form
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault()
                  const t = text.trim()
                  if (!t) return
                  addAgendaItem(t)
                  setText("")
                }}
              >
                <TextInput className="w-full sm:flex-1" label="Agenda item" placeholder="Approve 2027 budget" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
                <Button type="submit" variant="secondary" size={phone ? "xl" : "md"} fullWidth={phone} disabled={!text.trim()}>Add agenda item</Button>
              </form>
              {agenda.length === 0 ? (
                <Text tone="muted">No agenda items yet.</Text>
              ) : (
                <ContainedList label="Agenda">
                  {agenda.map((a, i) => (
                    <ContainedListItem
                      key={a.id}
                      icon={Document}
                      action={<Button size="sm" variant="danger-ghost" onClick={() => setRemoving(a)}>Remove</Button>}
                    >
                      {i + 1}. {a.text}
                    </ContainedListItem>
                  ))}
                </ContainedList>
              )}
            </>
          )}
        </Stack>

        <Stack gap="md">
          <Heading level={2}>Proxies</Heading>
          <Toggle
            label="Electronic proxies"
            stateText={{ on: "On", off: "Off" }}
            checked={!!settings.electronicProxies}
            onCheckedChange={(v) => setElectronicProxies(v)}
          />
          <InlineNotification
            kind={settings.electronicProxies ? "info" : "warning"}
            title={settings.electronicProxies ? "Owners can file proxies in the app." : "Needs a bylaw amendment first."}
            subtitle={PROXY_AMENDMENT}
          />
        </Stack>

        <Text variant="footnote" tone="muted">Anyone with this page open sees changes within about a second. Owners see the meeting date and agenda on the Proxies page.</Text>
      </Stack>

      <ConfirmModal
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove agenda item?"
        description="Directed proxies already filed keep their vote on it, but it won't be offered to new proxies."
        confirmLabel="Remove agenda item"
        danger
        onConfirm={() => removing && removeAgendaItem(removing)}
      />
      <ConfirmModal
        open={pendingDate !== null}
        onOpenChange={(o) => !o && setPendingDate(null)}
        title="Change the meeting date?"
        description="This clears the agenda. Proxies already filed stay with the date they name."
        confirmLabel="Change date"
        onConfirm={() => pendingDate && setNextMeeting(pendingDate)}
      />
    </>
  )
}
