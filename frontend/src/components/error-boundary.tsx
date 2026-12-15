import { Component, type ErrorInfo, type ReactNode } from "react"

/** Instead of a blank window when the page fails: the error, and a way to start again. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="max-w-xl">
          <h1 className="text-lg font-semibold">Something went wrong in the window</h1>
          <p className="mt-1 text-muted-foreground">Nothing was written to the fonts by this error. Reload the window to go on.</p>
          <pre className="mt-3 max-h-60 overflow-auto rounded-md border bg-muted p-3 font-mono text-xs whitespace-pre-wrap select-text">
            {String(error.stack || error)}
          </pre>
          <button className="mt-3 h-8 rounded-md border bg-button px-3 font-medium hover:bg-button-hover" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      </div>
    )
  }
}
