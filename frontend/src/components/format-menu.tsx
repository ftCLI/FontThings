import { FilterIcon, TriangleDownIcon, XIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Counter } from "@/components/ui/badge"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { FontFile } from "@/lib/api"

/** The kind of file of a font (TTF, OTF, WOFF2…) and whether it is variable: its format says both ("OTF VF"). */
export const kindOf = (f: FontFile) => f.format.replace(/ VF$/, "")
export const isVariable = (f: FontFile) => f.format.endsWith(" VF")

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/**
 * The quick filters by format, next to the filter field: the kinds of file the folder has, each with
 * its count, and variable or static fonts only. Nothing checked shows every font.
 */
export function FormatMenu(props: { fonts: FontFile[]; kinds: Set<string>; onKinds: (k: Set<string>) => void; axes: "variable" | "static" | null; onAxes: (a: "variable" | "static" | null) => void }) {
  const kinds = [...new Set(props.fonts.map(kindOf))].sort()
  const variable = props.fonts.filter(isVariable).length
  const active = props.kinds.size + (props.axes ? 1 : 0)
  // One kind and no mix of variable and static: nothing to choose.
  if (kinds.length < 2 && (variable === 0 || variable === props.fonts.length)) return null
  const item = (key: string, label: string, count: number, on: boolean, toggle: () => void) => (
    <DropdownMenuItem
      key={key}
      onSelect={(e) => {
        e.preventDefault()
        toggle()
      }}
    >
      <Checkbox checked={on} tabIndex={-1} className="pointer-events-none" />
      <span className="truncate">{label}</span>
      <Counter className="ml-auto">{count}</Counter>
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label={active ? `Format: ${plural(active, "filter")} on` : "Format"} title="Show only the fonts of a format">
          <FilterIcon /> <span className="max-[1199px]:hidden">Format</span>
          {active > 0 && <Counter>{active}</Counter>}
          <TriangleDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {kinds.length > 1 && (
          <>
            <DropdownMenuLabel>Kind of file</DropdownMenuLabel>
            {kinds.map((k) =>
              item(k, k, props.fonts.filter((f) => kindOf(f) === k).length, props.kinds.has(k), () => {
                const next = new Set(props.kinds)
                if (next.has(k)) next.delete(k)
                else next.add(k)
                props.onKinds(next)
              }),
            )}
          </>
        )}
        {variable > 0 && variable < props.fonts.length && (
          <>
            {kinds.length > 1 && <DropdownMenuSeparator />}
            <DropdownMenuLabel>Axes</DropdownMenuLabel>
            {item("variable", "Variable", variable, props.axes === "variable", () => props.onAxes(props.axes === "variable" ? null : "variable"))}
            {item("static", "Static", props.fonts.length - variable, props.axes === "static", () => props.onAxes(props.axes === "static" ? null : "static"))}
          </>
        )}
        {active > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                props.onKinds(new Set())
                props.onAxes(null)
              }}
            >
              <XIcon />
              Clear the filters
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

