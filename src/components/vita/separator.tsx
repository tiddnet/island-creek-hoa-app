/* Vita, generated from src/registry/ui/separator. Do not edit here; change it upstream in the design system and run `vita update`. */
import { Separator as SeparatorPrimitive } from "radix-ui"
import { cn } from "@/components/vita/lib/utils"

/** Separator, prefer whitespace first. Use a rule only when spacing alone can't separate groups. */
export function Separator({ className, orientation = "horizontal", decorative = true, ...props }: React.ComponentProps<typeof SeparatorPrimitive.Root>) {
  return (
    <SeparatorPrimitive.Root
      decorative={decorative}
      orientation={orientation}
      className={cn("shrink-0 bg-border-subtle", orientation === "horizontal" ? "h-px w-full" : "h-full w-px", className)}
      {...props}
    />
  )
}
