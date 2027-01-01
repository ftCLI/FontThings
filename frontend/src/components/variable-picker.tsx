import { useState } from "react"
import { TriangleDownIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { api, type Folder, type VariableFamily } from "@/lib/api"

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

/** The family of a group and its axes: "Muoto VAR · wght, wdth". */
const designLabel = (f: VariableFamily) => (f.design.includes(" · ") ? f.design : `${f.design} · ${f.tags.join(", ")}`)

/** The group of variable fonts worked on, the same in every page of the tool: one at a time. */
export function useVariableScope<F extends VariableFamily>(folder: Folder, groups: F[]) {
  const key = `fontthings.variable.scope:${folder.path}`
  const [chosen, setChosen] = useState(() => localStorage.getItem(key))
  // A file worked on alone gone back in its group (Undo), or the other way round: the closest one.
  const current = groups.find((g) => g.family === chosen) ?? groups.find((g) => g.design === chosen || chosen?.startsWith(`${g.design} · `)) ?? groups[0] ?? null
  const choose = (family: string) => {
    localStorage.setItem(key, family)
    setChosen(family)
  }
  return [current, choose] as const
}

/**
 * Which variable fonts the page works on: a group (the fonts of a family with the same axes, upright
 * and italic together) or one file of it. Not shown when the folder has one group only.
 */
export function VariablePicker(props: {
  folder: Folder
  groups: VariableFamily[]
  current: VariableFamily | null
  disabled?: boolean
  onChoose: (family: string) => void
  /** The files of a group were put apart or together: the page reads its fonts again. */
  onRegroup: () => void
  onError: (text: string) => void
}) {
  const { folder, groups, current } = props
  const designs = [...new Set(groups.map((g) => g.design))].map((design) => groups.filter((g) => g.design === design))
  if (!current || (designs.length < 2 && !groups.some((g) => g.alone))) return null
  const file = (id: number) => folder.fonts[id]?.file ?? ""
  const fail = (e: unknown) => props.onError(e instanceof Error ? e.message : String(e))
  const together = (of: VariableFamily[]) => {
    if (!of[0].alone) return props.onChoose(of[0].family)
    api.variableTogether(of[0].family).then(() => {
      props.onChoose(of[0].design)
      props.onRegroup()
    }, fail)
  }
  const alone = (of: VariableFamily[], id: number) => {
    const mine = of.find((g) => g.fonts.includes(id))!
    if (mine.alone) return props.onChoose(mine.family)
    api.variableAlone(mine.family).then((s) => {
      props.onChoose(s.families.find((f) => f.fonts.includes(id))!.family)
      props.onRegroup()
    }, fail)
  }
  const text = current.alone ? file(current.fonts[0]) : designLabel(current)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="min-w-0 shrink" disabled={props.disabled} aria-label={`Work on: ${text}`} title={`The table, Export and Write are about these fonts only:\n${current.fonts.map(file).join("\n")}`}>
          <span className="truncate">{text}</span>
          <TriangleDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[70vh] w-96 overflow-y-auto">
        {designs.map((of, k) => {
          const fonts = of.flatMap((g) => g.fonts)
          return (
            <div key={of[0].design}>
              {k > 0 && <DropdownMenuSeparator />}
              <DropdownMenuChoice checked={!current.alone && of.includes(current)} onSelect={() => together(of)}>
                <span className="truncate font-semibold">{designLabel(of[0])}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{fonts.length === 2 ? "both fonts" : plural(fonts.length, "font")}</span>
              </DropdownMenuChoice>
              {fonts.length > 1 &&
                fonts.map((id) => (
                  <DropdownMenuChoice key={id} className="pl-6" checked={current.alone && current.fonts.includes(id)} onSelect={() => alone(of, id)}>
                    <span className="truncate" title={file(id)}>
                      {file(id)}
                    </span>
                  </DropdownMenuChoice>
                ))}
            </div>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The fonts a page works on, for its Write; null when they are all those of the folder. */
export const writeScope = (groups: VariableFamily[], current: VariableFamily | null, folder: Folder) =>
  current && groups.length > 1 ? { ids: current.fonts, label: current.alone ? (folder.fonts[current.fonts[0]]?.file ?? current.family) : designLabel(current) } : undefined
