import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@/styles/app.css"
import { TooltipProvider } from "@/components/vita/tooltip"
import { Toaster } from "@/components/vita/notification"
import { Projects } from "./Projects"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <Projects />
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
