import { useId, useState } from "react"
import { ChoiceField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { api, isBrowserMode } from "@/lib/api"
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
      <ChoiceField
        control={<Checkbox className="mt-0.5" checked={props.value.reorderTables} disabled={props.disabled} onCheckedChange={(v) => props.onChange({ reorderTables: v === true })} />}
        label="Order the tables as the OpenType specification recommends"
        disabled={props.disabled}
      />
      <ChoiceField
        control={<Checkbox className="mt-0.5" checked={props.value.stamp} disabled={props.disabled} onCheckedChange={(v) => props.onChange({ stamp: v === true })} />}
        label={
          <>
            Update the modified date of the fonts written <span className="text-muted-foreground">head.modified</span>
          </>
        }
        disabled={props.disabled}
      />
    </div>
  )
}

/**
 * Where a write dialog saves the fonts: over them, or copies in a folder (typed or chosen with
 * Browse…, which the browser can't open). The same two radios in every write dialog.
 */
export function OutputTarget(props: {
  copies: boolean
  onCopies: (copies: boolean) => void
  folder: string
  onFolder: (folder: string) => void
  onError: (message: string) => void
  /** What the copies keep, after "Save copies in a folder". */
  copiesNote?: string
  /** Why the write can't start with this folder (none typed): said under the field, in red. */
  problem?: string | null
  disabled?: boolean
}) {
  const name = useId()
  const note = useId()
  const wrong = props.copies && props.problem ? props.problem : null
  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder()
      if (picked) props.onFolder(picked)
    } catch (e) {
      props.onError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="grid gap-3" role="radiogroup" aria-label="Where to save">
      <ChoiceField control={<Radio className="mt-0.5" name={name} checked={!props.copies} disabled={props.disabled} onChange={() => props.onCopies(false)} />} label="Overwrite the fonts" disabled={props.disabled} />
      <ChoiceField
        control={<Radio className="mt-0.5" name={name} checked={props.copies} disabled={props.disabled} onChange={() => props.onCopies(true)} />}
        label={`Save copies in a folder${props.copiesNote ? ` (${props.copiesNote})` : ""}`}
        disabled={props.disabled}
      />
      <div className="ml-6.5 flex gap-2">
        <Input
          className={cn("font-mono text-xs", wrong && "border-danger-border")}
          value={props.folder}
          disabled={!props.copies || props.disabled}
          aria-label="Folder of the copies"
          aria-invalid={wrong ? true : undefined}
          aria-describedby={wrong ? note : undefined}
          onChange={(e) => props.onFolder(e.target.value)}
        />
        {!isBrowserMode() && (
          <Button disabled={!props.copies || props.disabled} onClick={() => void browse()}>
            Browse…
          </Button>
        )}
      </div>
      {wrong && (
        <span id={note} role="alert" className="-mt-2 ml-6.5 text-xs text-destructive">
          {wrong}
        </span>
      )}
    </div>
  )
}
