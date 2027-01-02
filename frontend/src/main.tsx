import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import { Tooltips } from "./components/tooltips"
import { ErrorBoundary } from "./components/error-boundary"
import { initTheme } from "./lib/theme"
import Root from "./Root"

initTheme()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
      <Tooltips />
    </ErrorBoundary>
  </StrictMode>,
)
