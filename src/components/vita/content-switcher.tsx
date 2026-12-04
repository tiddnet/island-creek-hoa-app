/* Vita, generated from src/registry/ui/content-switcher. Do not edit here; change it upstream in the design system and run `vita update`. */
import * as React from "react"
import { ToggleGroup } from "radix-ui"
import type { IconType } from "@/components/vita/icons"
import { cn } from "@/components/vita/lib/utils"
import { Icon } from "@/components/vita/icon"
import { Tooltip } from "@/components/vita/tooltip"
import { useIndicator } from "@/components/vita/hooks/use-morph"
import { useDragSelect } from "@/components/vita/hooks/use-drag-select"

/**
 * ContentSwitcher, switch between alternate presentations of the SAME content (List | Grid, Day | Week | Month).
 * A segmented control. 2–5 segments, equal importance, one always selected.
 * Different content per option → Tabs.
 * Hold and nudge to browse: while pressed, each small sideways nudge snaps to the next/previous segment, no aiming.
 * Under a thumb: hold, then slide, and the segment under the thumb is the one selected.
 */
export interface ContentSwitcherItem {
  value: string
  label: string
  icon?: IconType
  disabled?: boolean
}

export function ContentSwitcher({
  items,
  value,
  defaultValue,
  onValueChange,
  size = "md",
  iconOnly,
  label,
  className,
}: {
  items: ContentSwitcherItem[]
  value?: string
  defaultValue?: string
  onValueChange?: (v: string) => void
  size?: "sm" | "md" | "lg"
  /** Icon-only segments (each still needs a label → tooltip). */
  iconOnly?: boolean
  /** Accessible name for the group. */
  label: string
  className?: string
}) {
  const [inner, setInner] = React.useState(defaultValue ?? items[0]?.value)
  const current = value ?? inner
  const [ref, rect] = useIndicator<HTMLDivElement>('[data-state="on"]')
  // Latest selection, so drag handlers (bound at press time) never act on a stale value.
  const latest = React.useRef(current)
  React.useEffect(() => {
    latest.current = current
  }, [current])
  const select = (v: string) => {
    if (v === latest.current) return
    latest.current = v
    setInner(v)
    onValueChange?.(v)
  }
  // Hold and nudge to browse (shared with Tabs): a gentle sideways swing snaps to the next/previous segment.
  const drag = useDragSelect("button[data-value]", (el) => el.dataset.value && select(el.dataset.value), { activeSelector: '[data-state="on"]' })
  return (
    <ToggleGroup.Root
      ref={ref}
      type="single"
      aria-label={label}
      value={current}
      onValueChange={(v) => {
        if (v) select(v) // always one selected
      }}
      onPointerDown={drag.onPointerDown}
      className={cn(
        // Sideways touches stay with the control (hold-and-slide); up and down stays the page's.
        "relative inline-flex w-fit touch-pan-y items-center gap-0.5 scope-md bg-layer-2 p-0.5 select-none *:touch-pan-y",
        size === "sm" ? "h-control-sm" : size === "lg" ? "h-control-lg" : "h-control-md",
        className,
      )}
    >
      {rect && (
        <span
          aria-hidden
          className={cn(!rect.slide && !drag.dragging && "transition-none", "pointer-events-none absolute top-0 left-0 rounded-inner-0.5 bg-raised shadow-raised ease-spring", drag.dragging ? "duration-moderate-01" : "duration-moderate-02")}
          style={{ width: rect.w, height: rect.h, transform: `translate(${rect.x + drag.offset}px, ${rect.y}px)` }}
        />
      )}
      {items.map((it) => {
        const btn = (
          <ToggleGroup.Item
            key={it.value}
            value={it.value}
            data-value={it.value}
            disabled={it.disabled}
            aria-label={iconOnly ? it.label : undefined}
            className={cn(
              "relative z-10 inline-flex h-full min-w-0 flex-1 items-center justify-center gap-2 rounded-inner-0.5 px-3 text-body text-muted-foreground whitespace-nowrap",
              " duration-fast-02 ease-productive focus-ring hover:text-foreground",
              "data-[state=on]:font-medium data-[state=on]:text-foreground",
              "disabled:text-disabled-foreground",
              iconOnly && "aspect-square px-0",
            )}
          >
            {it.icon && <Icon as={it.icon} />}
            {!iconOnly && it.label}
          </ToggleGroup.Item>
        )
        return iconOnly ? <Tooltip key={it.value} content={it.label}>{btn}</Tooltip> : btn
      })}
    </ToggleGroup.Root>
  )
}
