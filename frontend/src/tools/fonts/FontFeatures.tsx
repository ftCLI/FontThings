import { useState } from "react"
import type { Folder } from "@/lib/api"
import type { ToolId } from "@/tools"
import { FeaturesTool } from "@/tools/features/FeaturesTool"
import { FeaturesPage } from "@/tools/fonts/FeaturesPage"

const MODES = [
  ["font", "One font"],
  ["family", "Compare families"],
] as const

/** Fonts › Features: what the features of a font do, or how those of a family differ. */
export function FontFeatures(props: { folder: Folder; onChanged: () => void; onShowLog: () => void; onGo: (to: { tool: ToolId; page?: string; focus?: string }) => void }) {
  const [mode, setMode] = useState<"font" | "family">("font")
  const choice = (
    <div className="segmented shrink-0" role="radiogroup" aria-label="What to look at">
      {MODES.map(([id, title]) => (
        <button key={id} role="radio" aria-checked={mode === id} data-on={mode === id} onClick={() => setMode(id)}>
          <span>
            <span data-text={title}>{title}</span>
          </span>
        </button>
      ))}
    </div>
  )
  if (mode === "font") return <FeaturesPage folder={props.folder} onGo={props.onGo} mode={choice} />
  return <FeaturesTool {...props} page="compare" onPage={(page) => props.onGo({ tool: "features", page })} mode={choice} />
}
