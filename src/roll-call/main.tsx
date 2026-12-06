import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@/styles/app.css"
import { TooltipProvider } from "@/components/vita/tooltip"
import { Toaster } from "@/components/vita/notification"
import { RollCall } from "./RollCall"
import { SiteGate } from "@/shared/SiteGate"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <SiteGate>
        <RollCall />
      </SiteGate>
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
