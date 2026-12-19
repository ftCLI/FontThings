import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"

/** How the write dialogs save the fonts; one choice for all the tools, remembered. */
export interface SaveChoices {
  /** Save the tables in the order the OpenType specification recommends (``ftcli -rtb``). */
  reorderTables: boolean
  /** Give the fonts written the current time as ``head.modified`` (``ftcli -rts``). */
  stamp: boolean
}

const KEYS: Record<keyof SaveChoices, [key: string, fallback: boolean]> = {
  reorderTables: ["fontthings.reorder-tables", true],
  stamp: ["fontthings.stamp-modified", false],
}

function read(name: keyof SaveChoices): boolean {
  const [key, fallback] = KEYS[name]
  const value = localStorage.getItem(key)
  return value === null ? fallback : value === "1"
}

/**
 * The {@link SaveChoices} of the write dialogs. The tables are ordered by default, as the app
 * always did; the modified date is kept by default, as in ftcli.
 */
export function useSaveChoices(): [SaveChoices, (patch: Partial<SaveChoices>) => void] {
  const [choices, setChoices] = useState<SaveChoices>(() => ({ reorderTables: read("reorderTables"), stamp: read("stamp") }))
  const update = (patch: Partial<SaveChoices>) => {
    setChoices((c) => ({ ...c, ...patch }))
    for (const [name, value] of Object.entries(patch) as [keyof SaveChoices, boolean][]) {
      localStorage.setItem(KEYS[name][0], value ? "1" : "0")
    }
  }
  return [choices, update]
}

/** The check boxes of the write dialogs for {@link useSaveChoices}. */
export function SaveChoicesFields(props: { value: SaveChoices; onChange: (patch: Partial<SaveChoices>) => void; className?: string; disabled?: boolean }) {
  return (
    <div className={cn("grid gap-3", props.className)}>
      <label className={cn("flex items-center gap-2.5", props.disabled && "text-muted-foreground")}>
        <Checkbox checked={props.value.reorderTables} disabled={props.disabled} onCheckedChange={(v) => props.onChange({ reorderTables: v === true })} />
        Order the tables as the OpenType specification recommends
      </label>
      <label className={cn("flex items-center gap-2.5", props.disabled && "text-muted-foreground")}>
        <Checkbox checked={props.value.stamp} disabled={props.disabled} onCheckedChange={(v) => props.onChange({ stamp: v === true })} />
        Update the modified date of the fonts written
        <span className="text-muted-foreground">head.modified</span>
      </label>
    </div>
  )
}
