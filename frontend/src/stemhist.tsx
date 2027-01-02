import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import { Tooltips } from "./components/tooltips"
import { ErrorBoundary } from "./components/error-boundary"
import { startAlone } from "./lib/api"
import { initTheme } from "./lib/theme"
import StemhistApp from "./StemhistApp"

initTheme()
startAlone("stemhist")

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <StemhistApp />
      <Tooltips />
    </ErrorBoundary>
  </StrictMode>,
)
