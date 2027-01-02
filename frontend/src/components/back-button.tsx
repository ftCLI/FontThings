import { useEffect, useRef } from "react"
import { ArrowLeftIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"

/** From a tool with a screen of its own back to FontThings, first in its header: light as Primer's ParentLink, as the title is what counts there. It has the keyboard when the screen is shown. */
export function BackButton(props: { onBack: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => button.current?.focus(), [])
  return (
    <Button ref={button} variant="invisible" className="-ml-2 px-2" aria-label="Back to FontThings" title="Back to FontThings: what you changed here stays" onClick={props.onBack}>
      <ArrowLeftIcon /> <span className="fit-2:hidden">FontThings</span>
    </Button>
  )
}
