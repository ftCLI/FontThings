import { useId, useState } from "react"
import { ChoiceField, FormField } from "@/components/form-field"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { api, isBrowserMode } from "@/lib/api"
import { cn } from "@/lib/utils"

/** What a write does with a file that its folder has already: replace it, or give the new one a number. */
export const REPLACE_KEY = "fontthings.replace-copies"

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

/** What to do with the files that are in the folder already; one choice for all the write dialogs, remembered. */
export function FilesThereFields(props: { taken: string[]; replace: boolean; onReplace: (replace: boolean) => void; disabled?: boolean }) {
  const name = useId()
  const { taken } = props
  return (
    <>
      <Banner variant="warning">
        {taken.length === 1 ? "1 file is" : `${taken.length} files are`} in this folder already: {taken.slice(0, 3).join(", ")}
        {taken.length > 3 ? "…" : "."}
      </Banner>
      <FormField as="div" label="When a file with the same name is there">
        <div className="grid gap-2" role="radiogroup" aria-label="When a file with the same name is there">
          <ChoiceField control={<Radio className="mt-0.5" name={name} checked={props.replace} disabled={props.disabled} onChange={() => props.onReplace(true)} />} label="Replace it" disabled={props.disabled} />
          <ChoiceField control={<Radio className="mt-0.5" name={name} checked={!props.replace} disabled={props.disabled} onChange={() => props.onReplace(false)} />} label="Add a number to the name" disabled={props.disabled} />
        </div>
      </FormField>
    </>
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
