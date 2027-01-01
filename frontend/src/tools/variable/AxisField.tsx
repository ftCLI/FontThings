import { PauseIcon, PlayIcon, ReplyIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { NumberField } from "@/components/number-field"
import { Button } from "@/components/ui/button"
import type { Axis } from "./api"
import { fit, stepOf } from "./place"

/** What a typed value of an axis can be. */
export const axisLimits = (axis: Axis, min = axis.min, max = axis.max) => ({ kind: "float" as const, min, max })

/** An axis in the panel: its slider, its value to type, Play, and the way back to its default. */
export function AxisField(props: { axis: Axis; value: number; playing: boolean; onChange: (value: number) => void; onPlay: () => void }) {
  const { axis, value, playing } = props
  const play = playing ? `Stop ${axis.name}` : `Play ${axis.name} from end to end`
  const reset = `${axis.name} back to ${axis.default}`
  return (
    <FormField as="div" label={axis.name} limits={`${axis.tag}, ${axis.min} to ${axis.max}`}>
      <div className="flex items-start gap-1">
        <input
          type="range"
          aria-label={axis.name}
          className="mr-2 h-8 min-w-0 flex-1 accent-accent-text"
          min={axis.min}
          max={axis.max}
          step={stepOf(axis)}
          value={value}
          onChange={(e) => props.onChange(fit(axis, Number(e.target.value)))}
        />
        <div className="w-20">
          <NumberField limits={axisLimits(axis)} decimals={3} increment={stepOf(axis)} value={value} aria-label={`${axis.name}, value`} onChange={(v) => v !== null && props.onChange(fit(axis, v))} />
        </div>
        <Button variant="invisible" size="icon" aria-label={reset} title={reset} disabled={value === axis.default} onClick={() => props.onChange(axis.default)}>
          <ReplyIcon />
        </Button>
        <Button variant="invisible" size="icon" aria-label={play} title={play} onClick={props.onPlay}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </Button>
      </div>
    </FormField>
  )
}
