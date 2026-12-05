import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@/styles/app.css"
import { TooltipProvider } from "@/components/vita/tooltip"
import { Toaster } from "@/components/vita/notification"
import { BidPage } from "./BidPage"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <BidPage />
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
