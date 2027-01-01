import { useState } from "react"
import { DeviceDesktopIcon, MoonIcon, SunIcon } from "@primer/octicons-react"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { setThemeMode, themeMode, type ThemeMode } from "@/lib/theme"

const THEMES = (
  [
    ["system", "System", DeviceDesktopIcon],
    ["light", "Light", SunIcon],
    ["dark", "Dark", MoonIcon],
  ] as [ThemeMode, string, typeof SunIcon][]
).map(([value, label, icon]) => ({ value, label, icon, name: `${label} theme`, title: `${label} theme` }))

/** Light, dark or as the system: Primer's segmented control, with icons. */
export function ThemeSwitch() {
  const [mode, setMode] = useState<ThemeMode>(themeMode)
  return (
    <SegmentedControl
      aria-label="Theme"
      iconOnly
      value={mode}
      segments={THEMES}
      onChange={(value) => {
        setThemeMode(value)
        setMode(value)
      }}
    />
  )
}
