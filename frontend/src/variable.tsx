import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import { Tooltips } from "./components/tooltips"
import { ErrorBoundary } from "./components/error-boundary"
import { startAlone } from "./lib/api"
import { initTheme } from "./lib/theme"
import VariableApp from "./VariableApp"

initTheme()
startAlone("variable")

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary loses="Variable fonts">
      <VariableApp />
      <Tooltips />
    </ErrorBoundary>
  </StrictMode>,
)
