import type { InfoColumn } from "@/lib/api"
import { EditBox } from "@/tools/info/Cell"

/** A width typed in place, with the rules of every typed value (EditBox). */
export function WidthBox(props: {
  name: string
  max: number
  /** Why a width can't be added, or null. */
  check: (n: number) => string | null
  /** True when Enter or Esc is what closes it. */
  onKeys: (keys: boolean) => void
  onCancel: () => void
  onSet: (n: number) => void
}) {
  const column: InfoColumn = { key: "width", name: props.name, field: "", letter: "", kind: "int", width: 0, editable: true, set_only: false, choices: [], min: 1, max: props.max, help: "", recalc: null, deletable: false }
  return (
    <div role="group" aria-label={props.name} className="flex h-8 w-20 items-center" onInput={() => props.onKeys(false)} onKeyDownCapture={(e) => (e.key === "Enter" || e.key === "Escape") && props.onKeys(true)}>
      <EditBox
        column={column}
        value={null}
        // What is no width is said by EditBox, from the limits.
        check={(t) => (/^\d+$/.test(t) ? props.check(Number(t)) : null)}
        className="w-full"
        onCancel={props.onCancel}
        onSet={(n) => {
          if (typeof n === "number") props.onSet(n)
          props.onCancel()
        }}
      />
    </div>
  )
}
