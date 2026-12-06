import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@/styles/app.css"
import { TooltipProvider } from "@/components/vita/tooltip"
import { Toaster } from "@/components/vita/notification"
import { Directory } from "./Directory"
import { SiteGate } from "@/shared/SiteGate"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <SiteGate>
        <Directory />
      </SiteGate>
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
