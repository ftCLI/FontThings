import { useEffect, useState } from "react"
import { ChoiceField, FormField } from "@/components/form-field"
import { NumberField, limitsText } from "@/components/number-field"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import type { FixParam } from "@/lib/api"

const labelOf = (p: FixParam) => p.label || p.name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())

/** The values typed or chosen for a command, in a line ("Units per em: 1000"): what its closed row says. */
export const paramsText = (params: FixParam[], values: Record<string, unknown> | undefined) =>
  params
    .map((p) => [p, values?.[p.name]] as const)
    .filter(([p, v]) => p.type !== "bool" && v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))
    .map(([p, v]) => `${labelOf(p)}: ${Array.isArray(v) ? v.join(", ") : p.choice_labels[String(v)] ?? String(v)}`)
    .join(" · ")

/**
 * A parameter of a fix or a command, as every option of a panel (FormField, ChoiceField): a check
 * box with its label and help, or the label over the field (a menu of choices, a number with its
 * limits, names), with the help under it.
 */
export function ParamInput(props: { param: FixParam; value: unknown; disabled: boolean; onChange: (value: unknown) => void }) {
  const { param: p } = props
  const label = labelOf(p)
  if (p.type === "bool")
    return (
      <ChoiceField
        control={<Checkbox className="mt-0.5" checked={props.value === true} disabled={props.disabled} onCheckedChange={(v) => props.onChange(v === true)} />}
        label={label}
        help={p.help}
        disabled={props.disabled}
        title={p.flag}
      />
    )
  if (p.type === "str" && !p.choices)
    return (
      <FormField label={label} help={p.help} disabled={props.disabled} title={p.flag}>
        <NamesInput {...props} label={label} />
      </FormField>
    )
  // A small integer range is a choice too (italic-angle --mode 1-3).
  const choices = p.choices ?? (p.type === "int" && p.min !== null && p.max !== null && p.max - p.min <= 5 ? range(p.min, p.max) : null)
  if (choices)
    return (
      // The menu already says what each value means, when it can.
      <FormField label={label} help={Object.keys(p.choice_labels).length === 0 ? p.help : undefined} disabled={props.disabled} title={p.flag}>
        <Select className="w-fit" value={String(props.value)} disabled={props.disabled} onChange={(e) => props.onChange(p.type === "int" ? Number(e.target.value) : e.target.value)}>
          {choices.map((c) => (
            <option key={String(c)} value={String(c)}>
              {p.choice_labels[String(c)] ? `${c}: ${p.choice_labels[String(c)]}` : String(c)}
            </option>
          ))}
        </Select>
      </FormField>
    )
  return (
    <FormField label={label} limits={limitsText(p)} disabled={props.disabled} title={p.flag}>
      <NumberField
        limits={{ kind: p.type === "int" ? "int" : "float", min: p.min, max: p.max }}
        value={props.value as number | null}
        disabled={props.disabled}
        steps={p.steps}
        increment={p.increment}
        className="w-28"
        aria-label={label}
        onChange={props.onChange}
      >
        {p.help && <span className="text-xs text-muted-foreground">{p.help}</span>}
      </NumberField>
    </FormField>
  )
}

/** Names typed separated by spaces (a list), or one text; set when the field is left or Enter. */
function NamesInput(props: { label: string; param: FixParam; value: unknown; disabled: boolean; onChange: (value: unknown) => void }) {
  const { param: p } = props
  const shown = Array.isArray(props.value) ? props.value.join(" ") : props.value == null ? "" : String(props.value)
  const [text, setText] = useState(shown)
  useEffect(() => {
    setText(shown)
  }, [shown])
  const commit = () => {
    if (text.trim() === shown) return
    const words = text.split(/\s+/).filter(Boolean)
    props.onChange(p.multiple ? (words.length ? words : null) : text.trim() || null)
  }
  return (
    <Input
      className="w-full max-w-md font-mono text-xs"
      value={text}
      disabled={props.disabled}
      placeholder={p.multiple ? "*.alt01 a.ss02" : ""}
      aria-label={props.label}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit()
        if (e.key === "Escape") setText(shown)
      }}
    />
  )
}

const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i)
