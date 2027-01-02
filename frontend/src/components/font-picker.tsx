import { Select } from "@/components/ui/select"

export type PickedFont = { id: number; file: string; family: string }

/** The font shown, chosen among those open, by family. */
export function FontPicker(props: { fonts: PickedFont[]; font: PickedFont; onPick: (id: number) => void }) {
  const families = [...new Set(props.fonts.map((f) => f.family))]
  return (
    <Select className="w-64 min-w-48 shrink fit-3:min-w-32" value={props.font.id} onChange={(e) => props.onPick(Number(e.target.value))} aria-label="Font" title={props.font.file}>
      {families.map((family) => (
        <optgroup key={family} label={family || "No family name"}>
          {props.fonts
            .filter((f) => f.family === family)
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.file}
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  )
}
