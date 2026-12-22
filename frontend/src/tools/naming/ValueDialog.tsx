import { useEffect, useState } from "react"
import { FormField } from "@/components/form-field"
import { NumberField, limitsText } from "@/components/number-field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import type { Field, FontRow } from "@/tools/naming/api"

/** The classes a font can have. */
const CLASSES = {
  width: { kind: "int" as const, min: 1, max: 9 },
  weight: { kind: "int" as const, min: 1, max: 1000 },
}
export type OwnValue = { value: string | number | null; short: string; long: string }

/** What all the rows have, or null. */
const common = <T,>(rows: FontRow[], get: (r: FontRow) => T): T | null => (rows.length && rows.every((r) => get(r) === get(rows[0])) ? get(rows[0]) : null)

/** "Other…" in the menu of a value: a class or a slope and its words, typed for some fonts and not in the styles mapping. */
export function ValueDialog(props: {
  /** The value to set; null when the dialog is closed. */
  field: { id: Field; title: string } | null
  rows: FontRow[]
  onClose: () => void
  onApply: (value: OwnValue) => void
}) {
  const [value, setValue] = useState<OwnValue["value"]>(null)
  const [short, setShort] = useState("")
  const [long, setLong] = useState("")
  // Asked with a value missing or wrong: the fields say so, the button stays.
  const [asked, setAsked] = useState(false)
  const [wrong, setWrong] = useState(false)
  const id = props.field?.id
  useEffect(() => {
    if (!id) return
    const now = common(props.rows, (r) => r[id])
    setValue(id === "slope" ? (now === "oblique" ? "oblique" : "italic") : id === "optical" ? null : now)
    setShort(common(props.rows, (r) => r.words[id][0]) ?? "")
    setLong(common(props.rows, (r) => r.words[id][1]) ?? "")
    setAsked(false)
    setWrong(false)
    // The rows as they are when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const classes = id === "width" || id === "weight" ? CLASSES[id] : null
  const title = props.field?.title.toLowerCase()

  /** `typed`: the class sent by Enter in the same moment, not yet in `value`. */
  const run = (typed = value) => {
    if (wrong || (classes && typed === null) || !short.trim() || !long.trim()) return setAsked(true)
    props.onApply({ value: typed, short: short.trim(), long: long.trim() })
    props.onClose()
  }
  const missing = (text: string) => asked && !text.trim()
  const word = (label: string, help: string, text: string, set: (v: string) => void, autoFocus = false) => (
    <FormField
      label={label}
      help={
        missing(text) ? (
          <span role="alert" className="text-xs text-destructive">
            Type the {label.toLowerCase()}.
          </span>
        ) : (
          help
        )
      }
    >
      <Input autoFocus={autoFocus} value={text} onChange={(e) => set(e.target.value)} aria-invalid={missing(text) ? true : undefined} />
    </FormField>
  )
  return (
    <Dialog open={props.field !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            run()
          }}
        >
          <DialogHeader>
            <DialogTitle>Other {title}</DialogTitle>
            <DialogDescription>
              For {props.rows.length === 1 ? "this font" : `the ${props.rows.length} selected fonts`} only: the styles mapping doesn't change.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            {classes && (
              <FormField label="Class" limits={limitsText(classes)}>
                <NumberField
                  autoFocus
                  limits={classes}
                  value={value as number | null}
                  className="w-28"
                  onChange={setValue}
                  onProblem={setWrong}
                  onEnter={(n) => run(n)}
                >
                  {asked && value === null && (
                    <span role="alert" className="text-xs text-destructive">
                      Type the class.
                    </span>
                  )}
                </NumberField>
              </FormField>
            )}
            {id === "slope" && (
              <FormField label="Style flag">
                <Select className="w-40" value={String(value)} onChange={(e) => setValue(e.target.value)}>
                  <option value="italic">Italic</option>
                  <option value="oblique">Oblique</option>
                </Select>
              </FormField>
            )}
            {word("Long word", "The one in the names.", long, setLong, id === "optical")}
            {word("Short word", "Only where the naming options ask for it, or when a name is too long.", short, setShort)}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button">Cancel</Button>
            </DialogClose>
            <Button variant="primary" type="submit">
              Set {title}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
