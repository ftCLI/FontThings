// What the two exports share: the formats, the folder of the new files, why one can't start yet.
import { useState, type ReactNode } from "react"
import { ChoiceField, FormField } from "@/components/form-field"
import { OutputFolder, TakenNames } from "@/components/new-files-output"
import { Checkbox } from "@/components/ui/checkbox"
import { joinPath } from "@/lib/utils"
import type { Exported, Font, Job } from "./api"
import type { Family } from "./family"

/** Starts an export: the dialog closes, and the window shows how it goes. What keeps it from starting is thrown. */
export type Run = (job: Promise<Job>) => Promise<void>

/** The font of a family as its switch calls it: by its file, when both lean the same way. */
export const slopeLabel = (family: Family, font: Font): string => (family.fonts.length > 1 && family.fonts[0].italic === family.fonts[1].italic ? font.file : font.italic ? "Italic" : "Upright")

export const useOutput = (font: Font, name: string) => useState<Exported>({ folder: joinPath(font.folder, name), replace: false })

export function Output(props: { name: string; value: Exported; onChange: (to: Exported) => void; onError: (text: string) => void }) {
  const { value } = props
  return (
    <FormField as="div" label="Folder">
      <OutputFolder value={value.folder} onChange={(folder) => props.onChange({ ...value, folder })} onError={props.onError} />
      <TakenNames name={props.name} overwrite={value.replace} onChange={(replace) => props.onChange({ ...value, replace })} />
    </FormField>
  )
}

/** Several of a few things, side by side. */
export function Several(props: { label: string; all: readonly [value: string, label: string][]; value: string[]; onChange: (value: string[]) => void }) {
  const { value } = props
  return (
    <FormField as="div" label={props.label}>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {props.all.map(([v, label]) => (
          <ChoiceField key={v} control={<Checkbox className="mt-0.5" checked={value.includes(v)} onCheckedChange={(on) => props.onChange(on === true ? [...value, v] : value.filter((x) => x !== v))} />} label={label} />
        ))}
      </div>
    </FormField>
  )
}

export const formatsOf = (font: Font): [string, string][] => [
  ["desktop", font.desktop],
  ["woff2", "WOFF2"],
  ["woff", "WOFF"],
]

/** A reason under a field. */
export const Wrong = ({ children }: { children: ReactNode }) => (
  <span role="alert" className="text-xs text-destructive">
    {children}
  </span>
)
