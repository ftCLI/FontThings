import { useState } from "react"
import type { FontRow, Snapshot } from "@/tools/naming/api"
import { ChoiceField } from "@/components/form-field"
import type { SaveChoices } from "@/components/save-options"
import { Banner } from "@/components/ui/banner"
import { Checkbox } from "@/components/ui/checkbox"
import { WriteDialog as SharedWriteDialog, type Missing } from "@/components/write-dialog"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Write the fonts that change (not the skipped ones): the dialog of every write over the fonts,
 * with the choice of writing only the selected ones. It closes at once: the page shows the
 * progress, and the log the report of each font.
 */
export function WriteDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  snap: Snapshot
  count: number
  /** Why nothing can be written: name collisions, or no font that changes. */
  missing: Missing | null
  /** The selected rows, and how many of them would be written (checked and changed). */
  selectedIds: number[]
  selectedCount: number
  /** The rows to write whose font has edits waiting in Fonts (FontThings only). */
  waiting?: FontRow[]
  onWrite: (outputDir: string | null, ids: number[] | null, save: SaveChoices) => void
  onError: (message: string) => void
}) {
  const [onlySelected, setOnlySelected] = useState(false)
  const selection = onlySelected && props.selectedCount > 0
  const count = selection ? props.selectedCount : props.count
  const waiting = (props.waiting ?? []).filter((r) => !selection || props.selectedIds.includes(r.id))
  return (
    <SharedWriteDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      missing={props.missing}
      title={`Write ${plural(count, "changed font")}`}
      description="The new names, style flags and classes are written to the fonts that change. Skipped fonts and fonts that would not change are left as they are. The project files are saved first."
      folder={props.snap.folder}
      copiesName="named"
      action="Write"
      notes={(copies) =>
        !copies &&
        waiting.length > 0 && (
          <Banner variant="warning">
            {waiting.length === 1 ? "1 of these fonts has" : `${waiting.length} of these fonts have`} edits waiting in Fonts. Writing here keeps them waiting, and the
            Write of Fonts will put them on top of what Naming writes. To keep the values of Naming, take them back in Fonts (Changes) first.
            <ul className="mt-1.5 max-h-24 list-disc overflow-auto pl-4 font-mono text-xs">
              {waiting.map((r) => (
                <li key={r.id}>{r.file}</li>
              ))}
            </ul>
          </Banner>
        )
      }
      onWrite={(outputDir, save) => {
        props.onOpenChange(false)
        props.onWrite(outputDir, selection ? props.selectedIds : null, save)
      }}
      onError={props.onError}
    >
      {props.selectedIds.length > 0 && (
        <ChoiceField
          className="border-b pb-3"
          control={<Checkbox className="mt-0.5" checked={selection} disabled={!props.selectedCount} onCheckedChange={(v) => setOnlySelected(v === true)} />}
          label="Write only the selected fonts"
          help={
            props.selectedCount
              ? `${props.selectedCount} of the ${plural(props.selectedIds.length, "selected font")} ${props.selectedCount === 1 ? "changes" : "change"}`
              : `${props.selectedIds.length === 1 ? "The selected font doesn't change" : `None of the ${props.selectedIds.length} selected fonts changes`}`
          }
          disabled={!props.selectedCount}
        />
      )}
    </SharedWriteDialog>
  )
}
