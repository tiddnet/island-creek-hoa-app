/* Vita, generated from src/registry/ui/code-snippet. Do not edit here; change it upstream in the design system and run `vita update`. */
import * as React from "react"
import { Copy, Checkmark, ChevronDown } from "@/components/vita/icons"
import { cn } from "@/components/vita/lib/utils"
import { Icon, SwapIcon } from "@/components/vita/icon"
import { Tooltip } from "@/components/vita/tooltip"
import { gotcha } from "@/components/vita/gotcha"
import { AnimatedText } from "@/components/vita/animated"

/**
 * CodeSnippet, code or commands users will COPY.
 *   inline     → a token within a sentence (`npm install`)
 *   single     → one command; hugs its text, so Copy sits right beside it (never across an empty bar)
 *   multi      → blocks; collapses beyond `maxCollapsedLines`
 */
function useCopy() {
  const [copied, setCopied] = React.useState(false)
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text) } catch { /* clipboard blocked: still show feedback */ }
    setCopied(true)
    gotcha("Copied") // the acknowledgement sits beside the pointer, where the eyes already are
    setTimeout(() => setCopied(false), 1500)
  }
  return { copied, copy }
}

function CopyButton({ text, className }: { text: string; className?: string }) {
  const { copied, copy } = useCopy()
  return (
    <Tooltip content="Copy to clipboard">
      <button type="button" onClick={() => copy(text)} aria-label="Copy to clipboard" className={cn("relative tap flex size-control-sm shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-hover hover:text-foreground focus-ring", className)}>
        <SwapIcon as={copied ? Checkmark : Copy} className={copied ? "text-success" : undefined} />
      </button>
    </Tooltip>
  )
}

export function CodeSnippet({ type = "single", children, maxCollapsedLines = 12, className, hideCopy }: { type?: "inline" | "single" | "multi"; children: string; maxCollapsedLines?: number; className?: string; hideCopy?: boolean }) {
  const [expanded, setExpanded] = React.useState(false)
  const { copy } = useCopy()
  if (type === "inline") {
    return (
      <Tooltip content="Copy">
        <button type="button" onClick={() => copy(children)} className={cn("rounded-sm bg-layer-2 px-1 font-mono text-[0.92em] text-foreground hover:bg-layer-3 focus-ring", className)}>
          {children}
        </button>
      </Tooltip>
    )
  }
  const lines = children.split("\n").length
  const collapsible = type === "multi" && lines > maxCollapsedLines
  return (
    <div className={cn("relative flex scope-md bg-layer-1 font-mono text-footnote text-foreground", type === "single" ? "w-fit max-w-full items-center" : "w-full items-start", className)}>
      <pre className={cn("min-w-0 flex-1 overflow-x-auto px-3", type === "single" ? "py-1.5 whitespace-pre" : "py-2.5", collapsible && !expanded && "max-h-72 overflow-y-hidden")}>
        <code>{children}</code>
      </pre>
      {!hideCopy && <CopyButton text={children} className="m-1 rounded-inner-1" />}
      {collapsible && (
        <button type="button" onClick={() => setExpanded((e) => !e)} className="absolute right-2 bottom-2 flex h-control-sm items-center gap-1 rounded-sm bg-layer-1 px-2 font-sans text-footnote text-link hover:bg-hover focus-ring">
          <AnimatedText>{expanded ? "Show less" : "Show more"}</AnimatedText>
          <Icon as={ChevronDown} className={cn(" duration-moderate-01", expanded && "rotate-180")} />
        </button>
      )}
    </div>
  )
}
