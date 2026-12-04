/* Vita, generated from src/registry/ui/toolbar. Do not edit here; change it upstream in the design system and run `vita update`. */
import * as React from "react"
import { Toolbar as ToolbarPrimitive } from "radix-ui"
import type { IconType } from "@/components/vita/icons"
import { cn } from "@/components/vita/lib/utils"
import { Icon } from "@/components/vita/icon"
import { Tooltip } from "@/components/vita/tooltip"

/**
 * Toolbar, a row of related controls with roving focus (one Tab stop, arrows move within). Used by the Text toolbar pattern,
 * table toolbars and canvas tools. Group with separators; icons need labels (tooltips).
 */
export function Toolbar({ className, label, ...props }: React.ComponentProps<typeof ToolbarPrimitive.Root> & { label: string }) {
  return <ToolbarPrimitive.Root aria-label={label} className={cn("flex h-control-md w-fit items-center gap-0.5 scope-md border border-border-subtle bg-raised p-0.5 shadow-raised", className)} {...props} />
}

const btn = "inline-flex h-full aspect-square items-center justify-center rounded-inner-0.5 text-muted-foreground duration-fast-02 hover:bg-hover hover:text-foreground focus-ring data-[state=on]:bg-selected data-[state=on]:text-selected-foreground disabled:text-disabled-foreground"

export function ToolbarButton({ icon, label, className, ...props }: React.ComponentProps<typeof ToolbarPrimitive.Button> & { icon: IconType; label: string }) {
  return (
    <Tooltip content={label}>
      <ToolbarPrimitive.Button aria-label={label} className={cn(btn, className)} {...props}>
        <Icon as={icon} />
      </ToolbarPrimitive.Button>
    </Tooltip>
  )
}

export function ToolbarToggleGroup(props: React.ComponentProps<typeof ToolbarPrimitive.ToggleGroup>) {
  return <ToolbarPrimitive.ToggleGroup className="flex h-full items-center gap-0.5" {...props} />
}

export function ToolbarToggle({ icon, label, className, ...props }: React.ComponentProps<typeof ToolbarPrimitive.ToggleItem> & { icon: IconType; label: string }) {
  return (
    <Tooltip content={label}>
      <ToolbarPrimitive.ToggleItem aria-label={label} className={cn(btn, className)} {...props}>
        <Icon as={icon} />
      </ToolbarPrimitive.ToggleItem>
    </Tooltip>
  )
}

export function ToolbarSeparator() {
  return <ToolbarPrimitive.Separator className="mx-1 h-5 w-px bg-border-subtle" />
}
