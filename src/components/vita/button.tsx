/* Vita, generated from src/registry/ui/button. Do not edit here; change it upstream in the design system and run `vita update`. */
import * as React from "react"
import { Slot } from "radix-ui"
import { cva, type VariantProps } from "class-variance-authority"
import type { IconType } from "@/components/vita/icons"
import { cn, motionMs, EASE_PRODUCTIVE } from "@/components/vita/lib/utils"
import { Icon, SwapIcon, DrawnMark } from "@/components/vita/icon"
import { ErrorFilled } from "@/components/vita/icons"
import { Tooltip } from "@/components/vita/tooltip"
import { Group } from "@/components/vita/layout"
import { Kbd } from "@/components/vita/kbd"
import { useShortcut } from "@/components/vita/hooks/use-shortcut"
import { useTilt } from "@/components/vita/hooks/use-tilt"
import { useCoarsePointer } from "@/components/vita/hooks/use-media"
import { Thinking } from "@/components/vita/thinking"
import { animateChildren } from "@/components/vita/animated"

/**
 * Button, triggers an action. Clear hierarchy with restraint:
 * ONE primary per view. Everything else steps down: secondary → tertiary → ghost.
 *
 * Under a finger, a button with an icon shows ONLY the icon (its label stays for screen readers), so a row of
 * actions fits a phone. The primary keeps its words: it's the one action the person must read. Buttons that fill a
 * bar (ActionBar, a stacked ButtonSet) keep their words too, they have the room.
 * Full width only inside a panel, dialog or popover (ActionBar); in page content a button is as wide as its label.
 */

/** Set by ActionBar and a stacked ButtonSet: the buttons inside fill the row, so they keep their labels on touch. */
const KeepLabel = React.createContext(false)
const buttonVariants = cva(
  [
    // No will-change: the tilt's perspective already gives a hovered button its own layer, and on touch there is no tilt.
    "tilt relative inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-medium",
    // 240ms on the expressive curve: the hover lift and tilt ease in and out (110ms read as a snap).
    "squircle duration-moderate-02 ease-expressive",
    "focus-ring active:scale-98 motion-reduce:active:scale-100",
    "disabled:pointer-events-none disabled:bg-layer-2 disabled:text-disabled-foreground disabled:border-transparent",
    "aria-disabled:pointer-events-none aria-disabled:opacity-60",
  ],
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground ease-expressive hover:bg-primary-hover active:bg-primary-active active:scale-97",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary-hover",
        tertiary: "border border-primary bg-transparent text-primary hover:bg-primary hover:text-primary-foreground",
        ghost: "bg-transparent text-foreground hover:bg-hover active:bg-active",
        danger: "bg-error text-primary-foreground hover:bg-error-hover [--vita-ring:var(--vita-error)]",
        "danger-tertiary": "border border-error bg-transparent text-error-foreground hover:bg-error hover:text-primary-foreground [--vita-ring:var(--vita-error)]",
        "danger-ghost": "bg-transparent text-error-foreground hover:bg-error hover:text-primary-foreground [--vita-ring:var(--vita-error)]",
      },
      /* Symmetric padding, always. With an icon, the icon sits on the far right. */
      size: {
        sm: "h-control-sm px-2.5 text-body",
        md: "h-control-md px-3 text-body",
        lg: "h-control-lg px-4 text-body-lg",
        /** Hero calls to action, and dialog/panel actions. A rounder squircle, in proportion to its height. */
        xl: "h-12 px-5 text-body-lg [--vita-squircle-r:var(--vita-radius-lg)]",
      },
      fullWidth: { true: "w-full", false: "" },
    },
    defaultVariants: { variant: "primary", size: "md", fullWidth: false },
  },
)

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
  /** Icon from @/components/vita/icons. Always on the FAR RIGHT, after the label. */
  icon?: IconType
  /** @deprecated (0.2) Icons are always on the far right; this prop is ignored. */
  iconPosition?: "start" | "end"
  /** Working state: the orb thinks in the icon slot, the label can say what's happening. Blocks re-submit. */
  loading?: boolean
  /**
   * The CONSEQUENCE of the action, shown IN the button, never elsewhere. The button is the last thing the
   * user looks at; they never look away to learn what their click did. Controlled; or use `onAction`.
   */
  status?: ButtonStatus
  /** Labels per consequence, e.g. { loading: "Deploying", success: "Deployed", error: "Couldn't deploy" }. */
  feedback?: Partial<Record<Exclude<ButtonStatus, "idle">, string>>
  /** Runs the whole lifecycle for you: loading → success (or error) in the button → back to idle. Throw to fail. */
  onAction?: (e: React.MouseEvent<HTMLButtonElement>) => unknown | Promise<unknown>
  /** Left-hand shortcut that triggers this button, e.g. "mod+s". Shown in tooltips; announced via aria-keyshortcuts. */
  shortcut?: string
}

export type ButtonStatus = "idle" | "loading" | "success" | "error"

/** How long a consequence stays in the button before it settles back. */
const settleMs = { success: 1600, error: 2400 } as const

const statusTone = {
  success: "bg-success! text-primary-foreground! border-transparent!",
  error: "bg-error! text-primary-foreground! border-transparent!",
} as const

/**
 * A button's corners are Vita's squircle, everywhere: a corner class passed in (rounded-*, corner-shape, the squircle
 * radius) is dropped, with a warning in development. A container that must reshape its buttons (ButtonSet, ActionBar)
 * does it from the outside with `*:` selectors, never through a button's className.
 */
const SHAPE = /^(?:[\w-]+:)*(?:rounded(?:-\S+)?|\[corner-shape:[^\]]+\]|\[--vita-squircle-r:[^\]]+\])!?$/
const warned = new Set<string>()
export function keepShape(className?: string) {
  if (!className) return className
  const tokens = className.split(/\s+/)
  const dropped = tokens.filter((c) => SHAPE.test(c))
  if (!dropped.length) return className
  const key = dropped.join(" ")
  if (import.meta.env?.DEV && !warned.has(key)) {
    warned.add(key)
    console.warn(`Vita Button: the squircle is the button's own shape, so "${key}" was ignored.`)
  }
  return tokens.filter((c) => !SHAPE.test(c)).join(" ")
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, fullWidth, asChild, icon, iconPosition: _iconPosition, loading, status: statusProp, feedback, onAction, disabled, shortcut, children, onClick, ...props }, ref) => {
    void _iconPosition
    const [auto, setAuto] = React.useState<ButtonStatus>("idle")
    const settle = React.useRef(0)
    React.useEffect(() => () => window.clearTimeout(settle.current), [])
    const status: ButtonStatus = statusProp ?? (loading ? "loading" : auto)
    const busy = status === "loading"
    const run = async (e: React.MouseEvent<HTMLButtonElement>) => {
      onClick?.(e)
      if (!onAction || busy) return
      window.clearTimeout(settle.current)
      setAuto("loading")
      let next: "success" | "error" = "success"
      try {
        await onAction(e)
      } catch {
        next = "error"
      }
      setAuto(next)
      settle.current = window.setTimeout(() => setAuto("idle"), settleMs[next])
    }
    const Comp = asChild ? Slot.Root : "button"
    const inner = React.useRef<HTMLButtonElement | null>(null)
    React.useImperativeHandle(ref, () => inner.current as HTMLButtonElement)
    useShortcut(shortcut, () => inner.current?.click(), { enabled: !!shortcut && !disabled && !busy })
    const tilt = useTilt<HTMLButtonElement>({ max: 12, lift: 1.05 }, { onPointerMove: props.onPointerMove, onPointerLeave: props.onPointerLeave })
    const label = status !== "idle" && feedback?.[status] ? feedback[status] : children
    // Touch: the icon alone stands for the action (the label stays, read by screen readers), except on the primary
    // and on buttons that fill a bar. The consequence still plays in the slot: orb, check, error mark.
    const coarse = useCoarsePointer()
    const keepLabel = React.useContext(KeepLabel)
    const iconOnly = coarse && !!icon && (variant ?? "primary") !== "primary" && !fullWidth && !keepLabel && !asChild
    // The far-right slot carries the consequence: icon → thinking orb → drawn check / error mark.
    const slot =
      // Sofia draws at 24 (md) so she reads as Sofia, but -m-1 keeps her in the 16px icon slot: the button never grows.
      status === "loading" ? <Thinking mode="basic" size="md" tone="current" label={feedback?.loading ?? "Working"} className="-m-1" />
      : status === "success" ? <DrawnMark on className="animate-enter-fade" />
      : status === "error" ? <Icon as={ErrorFilled} size="sm" draw="in" />
      : icon ? <Icon as={icon} size="sm" /> : null
    // With an icon: label left, icon on the far right, a normal gap between.
    const withIcon = { sm: "gap-2", md: "gap-2.5", lg: "gap-3", xl: "gap-3" }[size ?? "md"]

    // The slot cross-fades: when the consequence changes (icon → Sofia → check), the old glyph scales and fades out
    // in place while the new one scales in. Nothing in the slot vanishes in one frame.
    const slotKey = status === "idle" ? "icon" : status
    const [cur, setCur] = React.useState<{ key: string; node: React.ReactNode }>({ key: slotKey, node: slot })
    const [leaving, setLeaving] = React.useState<{ key: string; node: React.ReactNode } | null>(null)
    if (cur.key !== slotKey) {
      setLeaving(cur.node ? cur : null)
      setCur({ key: slotKey, node: slot })
    }
    React.useEffect(() => {
      if (!leaving) return
      const t = window.setTimeout(() => setLeaving(null), 200)
      return () => window.clearTimeout(t)
    }, [leaving])

    // The width glides when the label or slot changes ("Save" → "Saving" → "Couldn't save"): measured before and
    // after the change, then animated, so the button never jumps to its new size.
    const lastWidth = React.useRef<number | null>(null)
    React.useLayoutEffect(() => {
      const el = inner.current
      if (!el || asChild) return
      const w = el.offsetWidth
      const from = lastWidth.current
      lastWidth.current = w
      const duration = motionMs(240) // moderate-02, on the theme's motion speed
      if (from === null || Math.abs(from - w) < 0.5 || !duration) return
      el.animate([{ width: `${from}px`, overflow: "clip" }, { width: `${w}px`, overflow: "clip" }], { duration, easing: EASE_PRODUCTIVE })
    }, [status, label, asChild])
    return (
      <Comp
        ref={inner}
        aria-keyshortcuts={shortcut}
        className={cn(
          buttonVariants({ variant, size, fullWidth }),
          slot && cn("justify-between", withIcon),
          iconOnly && cn(iconButtonSize[size ?? "md"], "justify-center gap-0 px-0"),
          busy && "pointer-events-none",
          status !== "idle" && status !== "loading" && statusTone[status],
          keepShape(className),
        )}
        disabled={asChild ? undefined : disabled}
        aria-busy={busy || undefined}
        data-status={status === "idle" ? undefined : status}
        onClick={asChild ? onClick : run}
        {...props}
        {...tilt}
      >
        {asChild ? (
          children
        ) : (
          <>
            <span aria-live="polite" className={cn("inline-flex items-center gap-2", iconOnly && "sr-only")}>{animateChildren(label)}</span>
            {(slot || leaving) && (
              <span className="relative flex shrink-0 items-center">
                {slot && <span key={slotKey} className={cn("flex items-center", (leaving || slotKey !== "icon") && "animate-enter-scale")}>{slot}</span>}
                {leaving && <span key={`out-${leaving.key}`} aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center animate-exit-scale">{leaving.node}</span>}
              </span>
            )}
          </>
        )}
      </Comp>
    )
  },
)
Button.displayName = "Button"

const iconButtonSize = { sm: "size-control-sm", md: "size-control-md", lg: "size-control-lg", xl: "size-12" } as const

export interface IconButtonProps extends Omit<ButtonProps, "icon" | "iconPosition" | "children" | "fullWidth"> {
  icon: IconType
  /** Required. Becomes aria-label AND the tooltip. An icon without a name is a bug. */
  label: string
  tooltipSide?: "top" | "bottom" | "left" | "right"
  /** Pressed state for toggle-style icon buttons (e.g. bold in a text toolbar). */
  pressed?: boolean
}

/** IconButton, icon-only action. Defaults to ghost. Always has a tooltip. */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ icon, label, variant = "ghost", size = "md", tooltipSide = "top", pressed, className, shortcut, ...props }, ref) => (
    <Tooltip content={shortcut ? <span className="inline-flex items-center gap-2">{label}<Kbd keys={shortcut} className="border-transparent bg-transparent text-inverse-foreground" /></span> : label} side={tooltipSide}>
      <Button
        ref={ref}
        variant={variant}
        size={size}
        aria-label={label}
        aria-pressed={pressed}
        shortcut={shortcut}
        className={cn(iconButtonSize[size ?? "md"], "px-0", pressed && "bg-selected text-selected-foreground", className)}
        {...props}
      >
        <SwapIcon as={icon} size={size === "lg" ? "md" : "sm"} />
      </Button>
    </Tooltip>
  ),
)
IconButton.displayName = "IconButton"

/**
 * ButtonSet, related buttons BELONG TOGETHER, so they touch: zero gap, joined edges. Max 3. Primary goes LAST.
 * `stacked` for narrow containers: vertical join, primary on top.
 */
export function ButtonSet({ className, stacked, children, ...props }: React.HTMLAttributes<HTMLDivElement> & { stacked?: boolean }) {
  return (
    <Group orientation={stacked ? "vertical" : "horizontal"} className={cn(stacked && "w-full flex-col-reverse *:w-full", className)} {...props}>
      {/* Stacked buttons fill their column: they keep their words on touch. */}
      <KeepLabel.Provider value={!!stacked}>{children}</KeepLabel.Provider>
    </Group>
  )
}

/**
 * ActionBar, the action row of a surface (modal, popover, side panel). Full-bleed, joined, no gaps; the surface owns the corners.
 * NEVER include Cancel/Close/Dismiss: the surface's × , Escape and click-outside already do that.
 * 1 action = full width. 2 actions = a secondary alternative (not a dismissal) + the primary.
 */
export function ActionBar({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="group"
      className={cn(
        "flex shrink-0 gap-0 border-t border-border-subtle",
        // Extra-large actions (the xl button size): decisive, easy targets at the bottom of the surface.
        "*:h-12 *:flex-1 *:justify-start *:rounded-none *:px-5 *:text-body-lg *:active:scale-100 *:[--vita-squircle-r:0px]",
        className,
      )}
      {...props}
    >
      {/* Bar actions fill the surface's width: they keep their words on touch. */}
      <KeepLabel.Provider value>{children}</KeepLabel.Provider>
    </div>
  )
}

export { buttonVariants }
