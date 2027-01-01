import { useState } from "react"
import { SegmentedControl } from "@/components/ui/segmented-control"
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
    <SegmentedControl className="shrink-0" aria-label="What to look at" value={mode} segments={MODES.map(([value, label]) => ({ value, label }))} onChange={setMode} />
  )
  if (mode === "font") return <FeaturesPage folder={props.folder} onGo={props.onGo} mode={choice} />
  return <FeaturesTool {...props} page="compare" onPage={(page) => props.onGo({ tool: "features", page })} mode={choice} />
}
