import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"

const KEY = "fontthings.stamp-modified"

/**
 * Whether the fonts written get the current time as their modified date (``head.modified``), as
 * ``ftcli -rts`` does. Off by default, as in ftcli; the choice is remembered for all the tools.
 */
export function useStampModified(): [boolean, (value: boolean) => void] {
  const [stamp, setStamp] = useState(() => localStorage.getItem(KEY) === "1")
  const set = (value: boolean) => {
    setStamp(value)
    localStorage.setItem(KEY, value ? "1" : "0")
  }
  return [stamp, set]
}

/** The check box of the write dialogs for {@link useStampModified}. */
export function StampOption(props: { checked: boolean; onChange: (value: boolean) => void; className?: string }) {
  return (
    <label className={cn("flex items-center gap-2.5", props.className)}>
      <Checkbox checked={props.checked} onCheckedChange={(v) => props.onChange(v === true)} />
      Update the modified date of the fonts written
      <span className="text-muted-foreground">head.modified</span>
    </label>
  )
}
