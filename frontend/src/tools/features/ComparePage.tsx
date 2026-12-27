import { useEffect, useMemo, useRef, useState } from "react"
import { ChevronDownIcon, ChevronRightIcon } from "@primer/octicons-react"
import { FontLink, SideList } from "@/components/side-list"
import { Button } from "@/components/ui/button"
import { LabelGroup } from "@/components/ui/label-group"
import { usePanelWidth } from "@/components/ui/panel-resizer"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import { api, type FeatureDifference, type FeaturesComparison, type Folder, type FontFile } from "@/lib/api"
import { inWords, plural } from "./common"
import type { FeaturesPageProps } from "./FeaturesTool"

type Comparison = {
  /** By family; null while the fonts are read. */
  families: Record<string, FeatureDifference[]> | null
  /** The fonts read, of how many. */
  read: number
  total: number
  /** The fonts with some difference. */
  different: Set<number> | null
}

/** How the fonts of each family differ, read when the page is opened and again when the folder changes. */
export function useComparison(folder: Folder, on: boolean, onError: (e: unknown) => void): Comparison {
  const [state, setState] = useState<FeaturesComparison | null>(null)
  const failed = useRef(onError)
  failed.current = onError
  useEffect(() => {
    if (!on) return
    let live = true
    const next = async () => {
      try {
        let s = await api.featuresCompare()
        while (live && s.left) {
          setState(s)
          s = await api.featuresCompare()
        }
        if (live) setState(s)
      } catch (e) {
        if (live) failed.current(e)
      }
    }
    void next()
    return () => {
      live = false
    }
  }, [folder, on])
  return useMemo(() => {
    const families = state && !state.left ? state.families : null
    const different = families && new Set(Object.values(families).flatMap((list) => list.flatMap((d) => d.fonts.map((f) => f.id))))
    return { families, different, read: state ? state.total - state.left : 0, total: state?.total ?? folder.fonts.length }
  }, [state, folder])
}

/** A difference in a few words, for the label of a font. */
function short(d: FeatureDifference, id: number) {
  const { texts, name } = d.fonts.find((f) => f.id === id)!
  if (d.kind === "feature") return { text: d.only ? `Has ${d.tag}` : `No ${d.tag}`, title: `${d.only ? "Few fonts of the family have" : "Other fonts of the family have"} ${inWords(d.tag)}` }
  if (d.kind === "characters") return { text: `${d.tag}: ${texts.length} fewer`, title: `${inWords(d.tag)} doesn't change ${plural(texts.length, "character")} that it changes in other fonts of the family` }
  return { text: `${d.tag}: other name`, title: `${inWords(d.tag)} is ${name ? `"${name}"` : "without a name"} here` }
}

const summary = (d: FeatureDifference, total: number) => {
  const n = d.fonts.length
  if (d.kind === "feature") return d.only ? `Only in ${n} of ${plural(total, "font")}` : `Missing in ${n} of ${plural(total, "font")}`
  if (d.kind === "characters") return `Changes fewer characters in ${n} of ${plural(total, "font")}`
  return d.usual ? `Another name in ${n} of ${plural(total, "font")}` : "Not the same name in every font"
}

/** The characters shown of a font before "+12". */
const SHOWN = 40

/** Compare: how the fonts of a family differ in their features. It changes nothing. */
export function ComparePage(props: FeaturesPageProps & { fonts: FontFile[]; comparison: Comparison; only: boolean; onOnly: (only: boolean) => void; onNames: () => void }) {
  const { table, rows, comparison, showPanel } = props
  const { families } = comparison
  const [width, setWidth] = usePanelWidth("fontthings.features.panel")
  // The differences opened, by their id: another font of another family can have the same one.
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [asked, setAsked] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!asked) return
    list.current?.querySelector(`[data-difference="${asked}"]`)?.scrollIntoView({ block: "nearest" })
    setAsked(null)
  }, [asked])

  const sizes = useMemo(() => {
    const by = new Map<string, number>()
    for (const f of props.fonts) by.set(f.family, (by.get(f.family) ?? 0) + 1)
    return by
  }, [props.fonts])
  const of = (f: FontFile) => families?.[f.family] ?? []
  const own = (f: FontFile) => of(f).filter((d) => d.fonts.some((x) => x.id === f.id))

  const font = table.focused
  const total = font ? (sizes.get(font.family) ?? 0) : 0
  const sections = font
    ? [
        { title: "Between the styles", text: "", differences: of(font).filter((d) => !d.slope) },
        { title: "Between upright and italic", text: "Often on purpose: an italic has other forms.", differences: of(font).filter((d) => d.slope) },
      ].filter((s) => s.differences.length)
    : []
  const fileOf = (id: number) => props.fonts.find((f) => f.id === id)?.file ?? String(id)

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const compared = [...new Set(rows.map((f) => f.family))].filter((name) => (sizes.get(name) ?? 0) > 1)
  const differing = compared.filter((name) => families?.[name])
  const footer = !families
    ? `Reading the fonts: ${comparison.read} of ${comparison.total}`
    : !compared.length
      ? "No family with more than one font is shown"
      : differing.length
        ? `${differing.length} of ${plural(compared.length, "family", "families")} shown ${differing.length === 1 ? "has" : "have"} differences`
        : "The fonts of each family shown have the same features"

  return props.frame({
    column: { title: "Differs from its family", tip: "What the features of the font do otherwise than in the other fonts of its family. Click one to see it" },
    cell: (f) => {
      if (!families) return { off: true, content: "Reading…" }
      const { error } = props.read(f.id)
      const differences = own(f)
      if (error) return { off: true, content: `Its features can't be read: ${error}` }
      if (!differences.length) return { off: true, content: (sizes.get(f.family) ?? 0) > 1 ? "Nothing missing" : "The only font of its family" }
      return {
        off: false,
        content: (
          <LabelGroup
            labels={[...differences.filter((d) => !d.slope), ...differences.filter((d) => d.slope)].map((d) => ({
              id: d.id,
              ...short(d, f.id),
              variant: d.slope ? "secondary" : "attention",
              onSelect: () => {
                table.setFocusId(f.id)
                showPanel(true)
                setOpen((s) => new Set(s).add(d.id))
                setAsked(d.id)
              },
            }))}
          />
        ),
      }
    },
    onEscape: () => false,
    panel: (
      <SideList
        title="Compare"
        text={font ? `${font.family || "No family name"}, ${plural(total, "font")}. Nothing is changed here.` : "No font is shown."}
        width={width}
        onResize={setWidth}
        onClose={() => showPanel(false)}
        controls={
          <ToggleSwitch checked={props.only} onCheckedChange={props.onOnly}>
            Only fonts that differ
          </ToggleSwitch>
        }
      >
        <div ref={list}>
          {font && !sections.length && (
            <p className="px-4 py-6 text-muted-foreground">{!families ? "Reading the features of the fonts…" : total < 2 ? "This font has no others of its family in the folder to be compared with." : "The fonts of this family have the same features, on the same characters."}</p>
          )}
          {sections.map((section) => (
            <section key={section.title} aria-label={section.title}>
              <div className="border-b bg-muted px-4 py-2">
                <h3 className="text-xs font-semibold">{section.title}</h3>
                {section.text && <p className="text-xs text-muted-foreground">{section.text}</p>}
              </div>
              {section.differences.map((d) => {
                const opened = open.has(d.id)
                return (
                  <div key={d.id} data-difference={d.id} className="border-b py-2">
                    <div className="px-2">
                      <button
                        className="flex w-full min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-left outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
                        aria-expanded={opened}
                        onClick={() => toggle(d.id)}
                      >
                        {opened ? <ChevronDownIcon className="shrink-0 text-muted-foreground" /> : <ChevronRightIcon className="shrink-0 text-muted-foreground" />}
                        <span className="min-w-0 flex-1">
                          <span className="block break-words">{inWords(d.tag)}</span>
                          <span className="block text-xs text-muted-foreground">{summary(d, total)}</span>
                        </span>
                      </button>
                    </div>
                    {opened && d.kind === "name" && (
                      <div className="grid justify-items-start gap-2 py-1 pr-4 pl-10">
                        {d.usual && <p className="text-xs text-muted-foreground">In the others: {d.usual}</p>}
                        <Button size="sm" onClick={props.onNames}>
                          Edit the names
                        </Button>
                      </div>
                    )}
                    {opened &&
                      d.fonts.map(({ id, texts, name }) => (
                        <div key={id} className="py-1.5 pr-4 pl-10">
                          <FontLink file={fileOf(id)} current={id === font?.id} className="block max-w-full" onClick={() => table.setFocusId(id)} />
                          {d.kind === "name" && <p className="text-xs break-words text-muted-foreground select-text">{name || "No name"}</p>}
                          {texts.length > 0 && (
                            <p className="text-xs break-words text-muted-foreground select-text">
                              Not changed: {texts.slice(0, SHOWN).join(" ")}
                              {texts.length > SHOWN && ` +${texts.length - SHOWN}`}
                            </p>
                          )}
                        </div>
                      ))}
                  </div>
                )
              })}
            </section>
          ))}
        </div>
      </SideList>
    ),
    footer,
  })
}
