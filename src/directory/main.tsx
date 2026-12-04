import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@/styles/app.css"
import { TooltipProvider } from "@/components/vita/tooltip"
import { Toaster } from "@/components/vita/notification"
import { Directory } from "./Directory"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <Directory />
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
