import { useEffect, useRef, useState } from "react"
import { PencilIcon, UndoIcon, XIcon } from "@primer/octicons-react"
import { FormField } from "@/components/form-field"
import { noFontShown, type Missing } from "@/components/write-dialog"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { LabelGroup } from "@/components/ui/label-group"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"
import { groupName } from "@/components/font-view"
import { api, type FontFile } from "@/lib/api"
import { bySet, canHaveName, nameOf, plural } from "./common"
import type { FeaturesPageProps } from "./FeaturesTool"
import { Preview } from "./preview"

/** The names typed, by family and by tag. */
export type FamilyNames = Record<string, Record<string, string>>

/**
 * Set names: what InDesign and the like show in the place of "Stylistic set 1", for the sets and
 * the character variants of the fonts. The panel has the names of one family, that of the font
 * shown: ss01 of a family is another thing than ss01 of the next.
 */
export function NamesPage(props: FeaturesPageProps & { fonts: FontFile[]; edits: FamilyNames; onEdits: (edits: FamilyNames) => void }) {
  const { read, table, targets, where, onEdits, showPanel } = props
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
  const familyOf = (id: number) => props.fonts[id].family
  const families = [...new Set(targets.map(familyOf))]
  // The font shown can be one that is not selected: then the panel has the first family that is.
  const shown = table.focused && families.includes(table.focused.family) ? table.focused.family : (families[0] ?? "")
  const family = groupName(shown, "family", "")
  const mine = targets.filter((id) => familyOf(id) === shown)
  const edits = props.edits[shown] ?? {}
  /** The names of each set in the fonts of the family, and how many have it. */
  const sets = new Map<string, { fonts: number; names: Set<string> }>()
  for (const id of mine)
    for (const f of setsOf(id)) {
      const s = sets.get(f.tag) ?? { fonts: 0, names: new Set<string>() }
      s.fonts++
      s.names.add(f.name)
      sets.set(f.tag, s)
    }
  const tags = [...sets.keys()].sort(bySet)
  /** What a font gets: its sets whose name becomes another. */
  const changesOf = (id: number) => {
    const typed = props.edits[familyOf(id)] ?? {}
    return setsOf(id).filter((f) => f.tag in typed && typed[f.tag].trim() !== f.name)
  }
  const changing = targets.filter((id) => changesOf(id).length)
  /** What a write does, family by family: the names that change some font of it, and those fonts. */
  const renames = families
    .map((f) => {
      const fonts = changing.filter((id) => familyOf(id) === f)
      const tags = [...new Set(fonts.flatMap((id) => changesOf(id).map((s) => s.tag)))]
      return { family: f, fonts, names: Object.fromEntries(tags.map((tag) => [tag, props.edits[f][tag]])) }
    })
    .filter((f) => f.fonts.length)
  const count = renames.reduce((n, f) => n + Object.keys(f.names).length, 0)
  const type = (tag: string, name: string) => {
    const names = sets.get(tag)!.names
    // Typed back as it was: nothing to change.
    if (names.size === 1 && names.has(name)) return back(tag)
    onEdits({ ...props.edits, [shown]: { ...edits, [tag]: name } })
  }
  const back = (tag: string) => {
    const { [tag]: _, ...rest } = edits
    onEdits({ ...props.edits, [shown]: rest })
  }

  // One name in the place of several, in the same family: they can be another set in some styles.
  const merged = renames.flatMap((f) =>
    Object.keys(f.names)
      .filter((tag) => new Set(targets.filter((id) => familyOf(id) === f.family).flatMap((id) => setsOf(id).filter((s) => s.tag === tag && s.name).map((s) => s.name))).size > 1)
      .map((tag) => `${tag} in ${groupName(f.family, "family", "")}`),
  )
  const anySet = targets.some((id) => setsOf(id).length > 0)

  const missing: Missing | null = !targets.length
    ? noFontShown(props.clearFilters)
    : !anySet
      ? { title: "No stylistic sets", text: `The ${plural(targets.length, "font")} ${where} have no stylistic sets nor character variants: the other features have no name of their own.` }
      : !changing.length
        ? { title: "No name to change", text: "Type the names in the panel. They are of the family of the font shown, and go to its fonts selected, or shown, that have the set: click a font of another family to type the names of that one.", action: props.panelOpen ? undefined : { label: "Show the options", run: () => showPanel(true) } }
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
              const name = changes.has(s.tag) ? props.edits[f.family][s.tag].trim() : s.name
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
            <h2 className="truncate text-sm font-semibold" title={family}>
              Set names of {family}
            </h2>
            <p className="text-xs text-muted-foreground">
              Apps such as InDesign show them in the place of "Stylistic set 1". In {mine.length === 1 ? `the font ${where}` : `the ${mine.length} fonts ${where}`} of the family.
              {families.length > 1 && " Click a font of another family for its names."}
            </p>
          </div>
          <Button variant="invisible" size="sm" className="px-1.5 text-muted-foreground" aria-label="Close" title="Close the panel" onClick={() => showPanel(false)}>
            <XIcon />
          </Button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto p-4">
          {!tags.length && <p className="text-muted-foreground">The {mine.length === 1 ? "font has" : "fonts of this family have"} no stylistic sets nor character variants.</p>}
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
                  help={[fonts < mine.length && `In ${fonts} of the ${mine.length} fonts.`, names.size > 1 && `Now ${known.map((n) => `"${n}"`).join(", ")}${names.has("") ? " or no name" : ""}: a name typed goes to all.`].filter(Boolean).join(" ") || undefined}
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
      title: `Change ${plural(count, "name")} in ${plural(changing.length, "font")}${renames.length > 1 ? ` of ${renames.length} families` : ""}`,
      copiesName: "features",
      note: merged.length > 0 && (
        <Banner variant="warning">
          The fonts have different names for {merged.join(" and ")}, which can be another set in some styles: they all become the one typed. To change some alone, select them.
        </Banner>
      ),
    },
    onWrite: (outputDir, reorder, stamp) => api.featuresRename(renames, outputDir, reorder, stamp),
    // What was typed for a family with no font in this write is still to do.
    onDone: () => onEdits(Object.fromEntries(Object.entries(props.edits).filter(([f]) => !renames.some((r) => r.family === f)))),
  })
}
