import { useEffect, useRef, useState } from "react"
import { PencilIcon, UndoIcon, XIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { noFontShown, type Missing } from "@/components/write-dialog"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { LabelGroup } from "@/components/ui/label-group"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { api } from "@/lib/api"
import { bySet, canHaveName, nameOf, plural } from "./common"
import type { FeaturesPageProps } from "./FeaturesTool"
import { Preview } from "./preview"

/** Set names: what InDesign and the like show in the place of "Stylistic set 1", for the sets and the character variants of the fonts. */
export function NamesPage(props: FeaturesPageProps & { edits: Record<string, string>; onEdits: (edits: Record<string, string>) => void }) {
  const { read, table, targets, where, edits, onEdits, showPanel } = props
  const [width, setWidth] = usePanelWidth("fontthings.features.panel")
  // The set whose field was used last: its preview is under it.
  const [open, setOpen] = useState<string | null>(null)
  const panel = useRef<HTMLElement>(null)
  // Asked for from the table: its field takes the keyboard when the panel is there.
  const [asked, setAsked] = useState<string | null>(null)
  useEffect(() => {
    if (!asked) return
    panel.current?.querySelector<HTMLInputElement>(`[data-set="${asked}"] input`)?.focus()
    setAsked(null)
  }, [asked])

  const setsOf = (id: number) => read(id).features.filter((f) => canHaveName(f.tag)).sort((a, b) => bySet(a.tag, b.tag))
  /** The names of each set in the fonts, and how many have it. */
  const sets = new Map<string, { fonts: number; names: Set<string> }>()
  for (const id of targets)
    for (const f of setsOf(id)) {
      const s = sets.get(f.tag) ?? { fonts: 0, names: new Set<string>() }
      s.fonts++
      s.names.add(f.name)
      sets.set(f.tag, s)
    }
  const tags = [...sets.keys()].sort(bySet)
  const edited = Object.fromEntries(Object.entries(edits).filter(([tag]) => sets.has(tag)))
  /** What a font gets: its sets whose name becomes another. */
  const changesOf = (id: number) => setsOf(id).filter((f) => f.tag in edited && edited[f.tag].trim() !== f.name)
  const changing = targets.filter((id) => changesOf(id).length)
  const type = (tag: string, name: string) => {
    const names = sets.get(tag)!.names
    // Typed back as it was: nothing to change.
    if (names.size === 1 && names.has(name)) return back(tag)
    onEdits({ ...edits, [tag]: name })
  }
  const back = (tag: string) => {
    const { [tag]: _, ...rest } = edits
    onEdits(rest)
  }

  // One name in the place of several: often the sets of other families, which are another thing.
  const merged = Object.keys(edited).filter((tag) => [...sets.get(tag)!.names].filter(Boolean).length > 1)

  const missing: Missing | null = !targets.length
    ? noFontShown(props.clearFilters)
    : !tags.length
      ? { title: "No stylistic sets", text: `The ${plural(targets.length, "font")} ${where} have no stylistic sets nor character variants: the other features have no name of their own.` }
      : !changing.length
        ? { title: "No name to change", text: "Type the names in the panel: each one goes to all the fonts selected, or shown, that have the set.", action: props.panelOpen ? undefined : { label: "Show the options", run: () => showPanel(true) } }
        : null

  return props.frame({
    column: { title: "Names of the sets", tip: "The names each font gives its stylistic sets and character variants. Click one to change it" },
    cell: (f) => {
      const own = setsOf(f.id)
      if (!own.length) return { off: true, content: read(f.id).error ? `Its features can't be read: ${read(f.id).error}` : "No stylistic sets" }
      const changes = new Set(changesOf(f.id).map((s) => s.tag))
      return {
        off: false,
        content: (
          <LabelGroup
            labels={own.map((s) => {
              const name = changes.has(s.tag) ? edited[s.tag].trim() : s.name
              return {
                id: s.tag,
                text: `${s.tag} ${name || "no name"}`,
                variant: changes.has(s.tag) ? "attention" : "secondary",
                title: `${changes.has(s.tag) ? `Now ${s.name || "without a name"}. ` : ""}Change its name`,
                onSelect: () => {
                  table.setFocusId(f.id)
                  showPanel(true)
                  setAsked(s.tag)
                },
              }
            })}
          />
        ),
      }
    },
    onEscape: () => false,
    panel: (
      <aside ref={panel} className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width }} aria-label="Set names">
        <PanelResizer width={width} onResize={setWidth} />
        <div className="flex shrink-0 items-start gap-2 border-b px-4 pt-3 pb-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">Set names</h2>
            <p className="text-xs text-muted-foreground">
              Apps such as InDesign show them in the place of "Stylistic set 1". In the {plural(targets.length, "font")} {where}.
            </p>
          </div>
          <Button variant="invisible" size="sm" className="px-1.5 text-muted-foreground" aria-label="Close" title="Close the panel" onClick={() => showPanel(false)}>
            <XIcon />
          </Button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto p-4">
          {!tags.length && <p className="text-muted-foreground">These fonts have no stylistic sets nor character variants.</p>}
          {tags.map((tag) => {
            const { fonts, names } = sets.get(tag)!
            const known = [...names].filter(Boolean)
            const font = table.focused
            const has = font && setsOf(font.id).some((s) => s.tag === tag)
            return (
              <div key={tag} data-set={tag} className="grid grid-cols-[minmax(0,1fr)] gap-3">
                <FormField
                  as="div"
                  label={
                    <>
                      <span className="min-w-0 flex-1 truncate">
                        {nameOf(tag)} <span className="font-normal text-muted-foreground">{tag}</span>
                      </span>
                      {tag in edits && (
                        <Button variant="invisible" size="sm" className="-my-1.5 px-1.5 text-muted-foreground" aria-label={`Take back the name of ${tag}`} title="Take back this name (Esc)" onClick={() => back(tag)}>
                          <UndoIcon />
                        </Button>
                      )}
                    </>
                  }
                  help={[fonts < targets.length && `In ${fonts} of the ${targets.length} fonts.`, names.size > 1 && `Now ${known.map((n) => `"${n}"`).join(", ")}${names.has("") ? " or no name" : ""}: a name typed goes to all.`].filter(Boolean).join(" ") || undefined}
                >
                  <Input
                    value={edits[tag] ?? (names.size === 1 ? [...names][0] : "")}
                    placeholder={tag in edits || names.size === 1 ? "No name" : `${names.size} names`}
                    aria-label={`Name of ${tag}`}
                    onFocus={() => setOpen(tag)}
                    onChange={(e) => type(tag, e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && back(tag)}
                  />
                </FormField>
                {open === tag && font && (
                  <Preview
                    font={font}
                    fonts={props.rows}
                    onFont={table.setFocusId}
                    title={`${nameOf(tag)} (${tag})`}
                    after={`With ${tag} on`}
                    absent={has ? null : `This font doesn't have ${tag}.`}
                    id={tag}
                    load={(id, text) => api.featuresDraw(id, text, [tag])}
                    sample={props.sample}
                    onSample={props.onSample}
                  />
                )}
              </div>
            )
          })}
        </div>
      </aside>
    ),
    footer: changing.length ? `${plural(changing.length, "font")} to change of ${targets.length} ${where}` : `No name changed in the ${plural(targets.length, "font")} ${where}`,
    command: {
      label: "Change names",
      icon: <PencilIcon />,
      missing,
      title: `Change ${plural(Object.keys(edited).length, "name")} in ${plural(changing.length, "font")}`,
      fontIds: changing,
      copiesName: "features",
      note: merged.length > 0 && (
        <Banner variant="warning">
          These fonts have different names for {merged.join(" and ")}, which can be another set in each family: they all become the one typed. To change one family alone, select its fonts.
        </Banner>
      ),
    },
    onWrite: (outputDir, reorder, stamp, replace) => api.featuresRename(edited, changing, outputDir, reorder, stamp, replace),
    onDone: () => onEdits({}),
  })
}
