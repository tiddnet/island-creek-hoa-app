import { useEffect, useState } from "react"
import { Stack } from "@/components/vita/layout"
import { Heading, Text } from "@/components/vita/text"
import { TextInput } from "@/components/vita/text-input"
import { Button } from "@/components/vita/button"
import { InlineNotification } from "@/components/vita/notification"
import { InlineLoading } from "@/components/vita/loading"
import { emailLoginLink, arrivedFromLoginLink, rememberedEmail, finishLogin } from "@/lib/auth"

/**
 * Passwordless login (login pattern, single column): enter an email, get a one-time link, open it to come back
 * logged in. Opening the link on another device asks for the email once more, to prove it's the same person.
 */
// One attempt per page load: a login link's code works once, and React may run effects twice in development.
let finishing = false

export function EmailLogin({ title, intro }: { title: string; intro: string }) {
  const arrived = arrivedFromLoginLink()
  const [email, setEmail] = useState(rememberedEmail() ?? "")
  const [state, setState] = useState<"idle" | "sending" | "sent" | "finishing" | "failed" | "send-failed">(
    arrived && rememberedEmail() ? "finishing" : "idle",
  )

  // Same device: the email was remembered when the link was sent, so finish without asking again.
  useEffect(() => {
    const remembered = rememberedEmail()
    if (arrived && remembered && !finishing) {
      finishing = true
      finishLogin(remembered).catch(() => setState("failed"))
    }
  }, [arrived])

  if (state === "finishing") return <InlineLoading description="Logging in" />

  const valid = /^\S+@\S+\.\S+$/.test(email.trim())
  const send = async () => {
    if (arrived) {
      setState("finishing")
      await finishLogin(email.trim()).catch(() => setState("failed"))
      return
    }
    setState("sending")
    await emailLoginLink(email.trim()).then(() => setState("sent"), () => setState("send-failed"))
  }

  return (
    <Stack gap="lg" className="max-w-sm">
      <Stack gap="sm">
        <Heading level={2}>{title}</Heading>
        <Text tone="muted">{arrived ? "Enter the email you used to request the link." : intro}</Text>
      </Stack>
      {state === "sent" ? (
        <InlineNotification
          kind="success"
          title={`Login link sent to ${email.trim()}`}
          subtitle="Open it on this device to continue. It can take a minute to arrive; check your spam folder too."
        />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) void send()
          }}
        >
          <Stack gap="md">
            <TextInput
              label="Email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {state === "failed" && (
              <InlineNotification kind="error" title="That link didn't work." subtitle="It may have expired or been used already. Request a new one." />
            )}
            {state === "send-failed" && (
              <InlineNotification kind="error" title="Couldn't send the login link." subtitle="Check the email address and your connection, then try again." />
            )}
            <div>
              <Button type="submit" size="lg" disabled={!valid} loading={state === "sending"}>
                {arrived ? "Log in" : "Email me a login link"}
              </Button>
            </div>
          </Stack>
        </form>
      )}
    </Stack>
  )
}
