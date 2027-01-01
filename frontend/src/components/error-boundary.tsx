import { Component, useState, type ErrorInfo, type ReactNode } from "react"
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"

/** Instead of a blank window when the page fails: what happened, and a way to go on. */
export class ErrorBoundary extends Component<{ children: ReactNode; /** The tool whose changes are in the page, and go with it. */ loses?: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    const { error } = this.state
    return error ? <ErrorPage details={String(error.stack || error)} loses={this.props.loses} /> : this.props.children
  }
}

/** The text of the error is for who reports it: closed, with a button that copies it. */
function ErrorPage({ details, loses }: { details: string; loses?: string }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<boolean | null>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details)
      setCopied(true)
    } catch {
      // The text is shown, to select it by hand.
      setCopied(false)
      setOpen(true)
    }
  }
  return (
    <div className="grid h-full place-items-center overflow-auto p-8">
      <div className="w-full max-w-xl" role="alert">
        <h1 className="text-xl font-semibold">Something went wrong in the window</h1>
        <p className="mt-1 text-muted-foreground">This error wrote nothing to the fonts. Reload the window to go on: the changes that wait for Write are {loses ? `lost in ${loses}, kept elsewhere` : "kept"}.</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button variant="primary" autoFocus onClick={() => location.reload()}>
            Reload
          </Button>
          <Button onClick={() => void copy()}>
            {copied ? <CheckIcon /> : <CopyIcon />} {copied ? "Details copied" : "Copy the details"}
          </Button>
        </div>
        {copied === false && <p className="mt-2 text-destructive">The details can't be copied from here: select the text below.</p>}
        <button className="mt-4 flex items-center gap-1 text-accent-text hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />} {open ? "Hide the details" : "Show the details"}
        </button>
        {open && <pre className="mt-2 max-h-60 overflow-auto rounded-md border bg-muted p-3 font-mono text-xs whitespace-pre-wrap select-text">{details}</pre>}
      </div>
    </div>
  )
}
