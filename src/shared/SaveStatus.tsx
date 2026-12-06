import { InlineLoading } from "@/components/vita/loading"
import { useSaveStatus } from "@/lib/save-status"

/** One Saving / Saved / Couldn't save indicator for a page that saves as you go. Put it in the PageHeader status slot. */
export function SaveStatus() {
  const s = useSaveStatus()
  return (
    <InlineLoading
      status={s.status}
      description={s.status === "inactive" ? undefined : s.description}
      onRetry={s.status === "error" ? s.retry : undefined}
    />
  )
}
