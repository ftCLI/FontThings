import * as React from "react"
import { cn } from "@/lib/utils"

interface Segment<T> {
  value: T
  label: string
  /** An icon before the label, or in its place with `iconOnly`. */
  icon?: React.ComponentType<{ className?: string }>
  /** What a screen reader says, when the label alone is not enough or is not shown. */
  name?: string
  title?: string
}

/**
 * Primer's SegmentedControl: one of a few choices, which applies at once. As Primer's, they are
 * buttons that say if they are pressed, each reached with Tab: no radios, which promise the arrow
 * keys. `onChange` is only for another choice, not for a click on the current one.
 */
function SegmentedControl<T extends string | number>(props: {
  "aria-label": string
  value: T
  segments: readonly Segment<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  iconOnly?: boolean
  /** Of the labels next to an icon: where the toolbar leaves them out. */
  labelClassName?: string
  className?: string
}) {
  return (
    <div role="group" aria-label={props["aria-label"]} className={cn("segmented", props.iconOnly && "icons", props.className)}>
      {props.segments.map(({ value, label, icon: Icon, name, title }) => {
        const on = value === props.value
        return (
          <button key={value} type="button" aria-pressed={on} data-on={on} disabled={props.disabled} aria-label={name ?? (Icon && label)} title={title} onClick={() => !on && props.onChange(value)}>
            <span>
              {Icon && <Icon className="size-4" />}
              {!props.iconOnly && (
                <span data-text={label} className={props.labelClassName}>
                  {label}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export { SegmentedControl }
