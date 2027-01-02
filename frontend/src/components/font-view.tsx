import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { FileDirectoryIcon, RowsIcon, SearchIcon, TriangleDownIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Counter } from "@/components/ui/badge"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { FormatMenu, isVariable, kindOf } from "@/components/format-menu"
import type { FontFile, Folder } from "@/lib/api"

export type GroupBy = "family" | "folder" | "none"
const GROUP_BY: { id: GroupBy; title: string }[] = [
  { id: "family", title: "Family" },
  { id: "folder", title: "Folder" },
  { id: "none", title: "No groups" },
]
const GROUP_KEY = "fontthings.group"

/** The folder of a font, relative to the open one ("" for the open folder itself). */
export const folderOf = (f: FontFile) => (f.file.includes("/") ? f.file.slice(0, f.file.lastIndexOf("/")) : "")
const nameOf = (f: FontFile) => f.file.slice(f.file.lastIndexOf("/") + 1)

/** The group a font is in, and the file as its row shows it: the name alone under the row of its folder. */
export const groupKey = (f: FontFile, by: GroupBy) => (by === "folder" ? folderOf(f) : by === "family" ? f.family : "")
export const fileIn = (f: FontFile, by: GroupBy) => (by === "folder" ? nameOf(f) : f.file)
/** The order of the groups in every table. */
export const compareGroups = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })
/** The name of a group: the family, or the folder with its whole path. */
export const groupName = (key: string, by: GroupBy, root: string) => (by === "folder" ? (key ? `${root}/${key}` : root) : key || "No family name")

/** The name of a group in its row. */
export function GroupTitle({ name, by }: { name: string; by: GroupBy }) {
  return (
    <>
      {by === "folder" && <FileDirectoryIcon className="shrink-0 text-muted-foreground" />}
      <span className="truncate font-semibold" title={name}>
        {name}
      </span>
    </>
  )
}

/**
 * What the tools share about the fonts of the open folder: the fonts shown (the filter field, the
 * Format menu), how they are grouped, the fonts selected and the one shown in the panel. A tool
 * opened after another finds the same fonts, selected the same way.
 */
type FontView = {
  filter: string
  setFilter: (text: string) => void
  kinds: Set<string>
  setKinds: (kinds: Set<string>) => void
  axes: "variable" | "static" | null
  setAxes: (axes: "variable" | "static" | null) => void
  /** Some filter is on. */
  filtered: boolean
  clearFilters: () => void
  /** The font passes the filter field and the Format menu. */
  matches: (f: FontFile) => boolean
  /** As `matches`, with text of the tool that the field finds the font by too (Naming: the names it will get). */
  finds: (f: FontFile, more: string) => boolean
  groupBy: GroupBy
  setGroupBy: (by: GroupBy) => void
  /** The name of the open folder, for the titles of the folders. */
  root: string
  selected: Set<number>
  setSelected: React.Dispatch<React.SetStateAction<Set<number>>>
  focusId: number | null
  setFocusId: (id: number | null) => void
}

const Context = createContext<FontView | null>(null)

/** Around the tools of a folder: give it the path of the folder as `key`, so another folder starts anew. */
export function FontViewProvider({ folder, shown, children }: { folder: Folder; /** Kept at the font shown, for what opens it in another window. */ shown?: React.RefObject<number | null>; children: React.ReactNode }) {
  const [filter, setFilter] = useState("")
  const [kinds, setKinds] = useState<Set<string>>(new Set())
  const [axes, setAxes] = useState<"variable" | "static" | null>(null)
  const [chosenGroup, setChosenGroup] = useState(() => GROUP_BY.find((g) => g.id === localStorage.getItem(GROUP_KEY))?.id ?? null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [focusId, setFocusId] = useState<number | null>(null)
  useEffect(() => {
    if (shown) shown.current = focusId
  }, [shown, focusId])

  // Until one is chosen: by folder when the fonts are in subfolders, else by family.
  const subfolders = useMemo(() => folder.fonts.some((f) => f.file.includes("/")), [folder.fonts])
  const groupBy = chosenGroup ?? (subfolders ? "folder" : "family")

  // The folder read again can number its fonts anew (files added, moved): the selection follows the files.
  const files = useRef(new Map<number, string>())
  useEffect(() => {
    const before = files.current
    files.current = new Map(folder.fonts.map((f) => [f.id, f.file]))
    if (!before.size) return
    const idOf = new Map(folder.fonts.map((f) => [f.file, f.id]))
    // An id the folder doesn't have (a collection of the Converter) stays as it is.
    const now = (id: number) => (before.has(id) ? idOf.get(before.get(id)!) : id)
    setSelected((sel) => {
      const next = [...sel].map(now).filter((id) => id !== undefined)
      return next.length === sel.size && next.every((id) => sel.has(id)) ? sel : new Set(next)
    })
    setFocusId((id) => (id === null ? null : (now(id) ?? null)))
  }, [folder.fonts])

  const finds = useCallback(
    (f: FontFile, more: string) => {
      const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
      const text = `${f.file} ${f.format} ${f.family} ${f.style} ${f.hinting} ${more}`.toLowerCase()
      return (!kinds.size || kinds.has(kindOf(f))) && (!axes || isVariable(f) === (axes === "variable")) && words.every((w) => text.includes(w))
    },
    [filter, kinds, axes],
  )
  const matches = useCallback((f: FontFile) => finds(f, ""), [finds])
  const view = useMemo<FontView>(
    () => ({
      filter,
      setFilter,
      kinds,
      setKinds,
      axes,
      setAxes,
      filtered: Boolean(filter.trim() || kinds.size || axes),
      clearFilters: () => {
        setFilter("")
        setKinds(new Set())
        setAxes(null)
      },
      matches,
      finds,
      groupBy,
      setGroupBy: (by) => {
        setChosenGroup(by)
        localStorage.setItem(GROUP_KEY, by)
      },
      root: folder.path.split(/[\\/]/).pop() ?? "",
      selected,
      setSelected,
      focusId,
      setFocusId,
    }),
    [filter, kinds, axes, matches, finds, groupBy, folder.path, selected, focusId],
  )
  return <Context.Provider value={view}>{children}</Context.Provider>
}

/** The fonts selected and the one shown: all that a table of fonts needs of it. */
export type FontSelection = Pick<FontView, "selected" | "setSelected" | "focusId" | "setFocusId">

/** The selection the tools of FontThings share, or the one a tool with a screen of its own gives. */
export function useFontSelection(own?: FontSelection): FontSelection {
  const view = useContext(Context)
  const selection = own ?? view
  if (!selection) throw new Error("A table of fonts needs FontViewProvider, or a selection of its own")
  return selection
}

export function useFontView() {
  const view = useContext(Context)
  if (!view) throw new Error("useFontView outside FontViewProvider")
  return view
}

/**
 * The filters of the fonts in the toolbar of a tool: the filter field, the Format menu and, where
 * the tool groups its rows as the others, "Group by".
 */
export function FontFilters(props: { fonts: FontFile[]; group?: boolean }) {
  const view = useFontView()
  return (
    <>
      <div className="relative w-72 min-w-44 shrink fit-3:min-w-28 fit-4:w-48">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-8" placeholder="Filter by file, family, style or format" value={view.filter} onChange={(e) => view.setFilter(e.target.value)} aria-label="Filter fonts" />
      </div>
      <FormatMenu fonts={props.fonts} kinds={view.kinds} onKinds={view.setKinds} axes={view.axes} onAxes={view.setAxes} />
      {props.group && <GroupByMenu value={view.groupBy} folders={new Set(props.fonts.map(folderOf)).size} onChange={view.setGroupBy} />}
    </>
  )
}

/** Primer's ActionMenu with a single choice: how the rows of the table are grouped. */
function GroupByMenu(props: { value: GroupBy; folders: number; onChange: (g: GroupBy) => void }) {
  const current = GROUP_BY.find((g) => g.id === props.value)!
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label={`Group by: ${current.title}`} title="Group the fonts by family, by the folder they are in, or not at all">
          <RowsIcon /> <span className="fit-1:hidden">Group by:</span> <span className="font-semibold fit-2:hidden">{current.title}</span>
          <TriangleDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel>Group by</DropdownMenuLabel>
        {GROUP_BY.map((g) => (
          <DropdownMenuChoice key={g.id} checked={g.id === props.value} onSelect={() => props.onChange(g.id)}>
            <span className="flex-1">{g.title}</span>
            {g.id === "folder" && <Counter>{props.folders}</Counter>}
          </DropdownMenuChoice>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A family or a folder with its fonts: a group of FontTable without its note, which the tool adds. */
export type FontsOfGroup<F> = { key: string; fonts: F[]; label: string; title: React.ReactNode }

/**
 * The fonts by family or by folder, as "Group by" says: the groups in the order of their names,
 * the fonts of each in the order given. Folders are one level, each with its whole path. With no
 * groups, `groups` is undefined. `rows` are the fonts in the order of the table, and `fileOf` the
 * file as a row shows it: its name alone under the row of its folder.
 */
export function useFontGroups<F extends FontFile>(fonts: F[]) {
  const { groupBy, root } = useFontView()
  return useMemo(() => {
    const fileOf = (f: FontFile) => fileIn(f, groupBy)
    if (groupBy === "none") return { groups: undefined, rows: fonts, fileOf }
    const by = new Map<string, F[]>()
    for (const f of fonts) {
      const key = groupKey(f, groupBy)
      by.set(key, [...(by.get(key) ?? []), f])
    }
    const groups = [...by]
      .sort(([a], [b]) => compareGroups(a, b))
      .map(([key, fonts]): FontsOfGroup<F> => {
        const name = groupName(key, groupBy, root)
        return { key, fonts, label: `Select ${name}`, title: <GroupTitle name={name} by={groupBy} /> }
      })
    return { groups, rows: groups.flatMap((g) => g.fonts), fileOf }
  }, [fonts, groupBy, root])
}
