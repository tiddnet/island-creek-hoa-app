import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@/styles/app.css"
import { TooltipProvider } from "@/components/vita/tooltip"
import { Landing } from "./Landing"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <Landing />
    </TooltipProvider>
  </StrictMode>,
)
