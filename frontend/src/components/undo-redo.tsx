import { useEffect, useRef } from "react"
import { RedoIcon, UndoIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { keyText } from "@/lib/keys"

/**
 * Undo and Redo of a tool: the two buttons of its toolbar, whose tooltip says what each takes
 * back, and their keys (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z: not while typing in a field, where they
 * take back what was typed, nor under a dialog). Every tool that takes something back uses it.
 */
export function UndoRedo(props: {
  /** What Undo takes back and Redo makes again, as their tooltips say it; nothing when there is none. */
  undo: string | null | undefined
  redo: string | null | undefined
  /** While the tool works: the buttons are off and the keys do nothing. */
  disabled?: boolean
  onTravel: (back: boolean) => void
  /**
   * In a narrow window the buttons keep only their icon, so that the toolbar fits: the class
   * that hides their text under the width where the toolbar of the tool gets tight
   * ("max-[1439px]:hidden").
   */
  narrow: string
  /** False when the tool has the keys of its own (Naming, with the keys of its pages). */
  keys?: boolean
}) {
  const { undo, redo, disabled } = props
  const travel = (back: boolean) => {
    if (disabled || !(back ? undo : redo)) return
    props.onTravel(back)
  }
  const travelNow = useRef(travel)
  travelNow.current = travel
  const keys = props.keys ?? true
  useEffect(() => {
    if (!keys) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const key = e.key.toLowerCase()
      const back = key === "z" && !e.shiftKey
      if (!back && !(key === "y" || (key === "z" && e.shiftKey))) return
      const at = e.target as HTMLElement | null
      if (at && (at.tagName === "INPUT" || at.tagName === "TEXTAREA" || at.tagName === "SELECT" || at.isContentEditable)) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      travelNow.current(back)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [keys])
  return (
    <>
      <Button aria-label="Undo" disabled={disabled || !undo} onClick={() => travel(true)} title={undo ? `Undo: ${undo} (${keyText("Ctrl+Z")})` : "Nothing to undo"}>
        <UndoIcon /> <span className={cn(props.narrow)}>Undo</span>
      </Button>
      <Button aria-label="Redo" disabled={disabled || !redo} onClick={() => travel(false)} title={redo ? `Redo: ${redo} (${keyText("Ctrl+Y")})` : "Nothing to redo"}>
        <RedoIcon /> <span className={cn(props.narrow)}>Redo</span>
      </Button>
    </>
  )
}
