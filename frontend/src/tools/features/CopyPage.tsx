import { CopyIcon, TriangleDownIcon, XIcon } from "@primer/octicons-react"
import { ChoiceField, FormField } from "@/components/form-field"
import { OperationsPanel, type PanelOperation } from "@/components/operations-panel"
import { noFontShown, type Missing } from "@/components/write-dialog"
import { Badge, Counter } from "@/components/ui/badge"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DropdownMenu, DropdownMenuChoice, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { LabelGroup } from "@/components/ui/label-group"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"
import { SETS, isSet, nameOf, plural } from "./common"
import type { FeaturesPageProps } from "./FeaturesTool"
import { Preview } from "./preview"

/** A set worth making: some features that go together, for one use. `needs`: without them it isn't that set. */
type Recipe = PanelOperation & { group: string; tags: string[]; needs?: string[] }
const recipe = (group: string, id: string, title: string, tags: string[], summary: string, description: string[], needs?: string[]): Recipe => ({ group, id, title, tags, summary, description, needs, scope: [], params: [] })

const OWN = "own"
const RECIPES: Recipe[] = [
  recipe("Small caps", "all-small-caps", "All small caps", ["c2sc", "smcp"], "Capitals and small letters both become small caps", [
    "For acronyms, and for headings in small caps only. The brackets and the figures made for the small caps come with it, in the fonts that have them.",
    "The case-sensitive forms (case) don't go with it: they are as high as the capitals.",
  ]),
  recipe("Small caps", "small-caps", "Small caps", ["smcp"], "The small letters become small caps, the capitals stay", ["For names and titles with their capitals."]),
  recipe(
    "Capitals",
    "case-sensitive",
    "Case-sensitive forms",
    ["case", "lnum"],
    "Brackets, dashes and signs at the height of the capitals",
    ["For text already typed in capitals: it doesn't change the letters into capitals. The lining figures come with them, where the font has them.", "The capital spacing (cpsp) is not copied: it moves the glyphs, it doesn't replace them."],
    ["case"],
  ),
  recipe("Figures and signs", "superscript", "Superscript", ["sups"], "The small raised figures of the font", ["For the marks of the notes: drawn for it, not reduced by the application."]),
  recipe("Figures and signs", "subscript", "Subscript", ["subs"], "The small lowered figures of the font", ["Drawn for it, not reduced by the application."]),
  recipe("Figures and signs", "inferiors", "Scientific inferiors", ["sinf"], "The figures of the formulas (H₂O)", ["Lower than the subscript in some fonts, the same in others."]),
  recipe("Figures and signs", "fractions", "Fractions", ["frac"], "1/2 becomes a fraction", ["Turn it on only for the fractions: in some fonts it changes every figure."]),
  recipe("Figures and signs", "ordinals", "Ordinals", ["ordn"], "The raised letters of 1st and 2nd", ["Turn it on only for the ordinals: in some fonts it raises every letter."]),
  recipe("Figures and signs", "zero", "Slashed zero", ["zero"], "The zero that can't be taken for an O", ["For codes and serial numbers."]),
  recipe("Your own", OWN, "Other features", [], "The features you choose, in one set", ["Several features become one: Word turns on one stylistic set at a time."]),
]

/** The tag and the name of a set: `target` null is the first set free in all the fonts, `name` null the one of the recipe. */
type CopyOptions = { target: string | null; other: boolean; name: string | null }
const AUTO: CopyOptions = { target: null, other: false, name: null }

export type CopyChoice = {
  chosen: Set<string>
  /** The set opened in the panel. */
  focus: string | null
  options: Record<string, CopyOptions>
  /** The features of the set "Other features". */
  own: string[]
  removeOld: boolean
}
export const noCopies: CopyChoice = { chosen: new Set(), focus: null, options: {}, own: [], removeOld: false }

/** Without all of these a font doesn't get the set: half of one would be another thing. The features chosen by hand are copied where they are. */
const needsOf = (r: Recipe) => (r.id === OWN ? [] : (r.needs ?? r.tags))
const canMake = (needs: string[], tags: string[]) => needs.every((t) => tags.includes(t))

/** Why a tag typed can't be one. */
const tagProblem = (tag: string) => (/^[\x21-\x7e]{1,4}$/.test(tag) ? null : "A tag has up to 4 characters: letters without accents and numbers.")

/** What a copy makes: the features, the tag and the name. */
type Copy = { id: string; title: string; old: string[]; tag: string; name: string; needs: string[]; problem: string | null }

/** Copy: sets made of other features, for the applications that have the stylistic sets but not those. */
export function CopyPage(props: FeaturesPageProps & { choice: CopyChoice; onChoice: (choice: CopyChoice) => void }) {
  const { read, table, targets, where, choice, showPanel } = props
  const set = (change: Partial<CopyChoice>) => props.onChoice({ ...choice, ...change })
  const tagsOf = (id: number) => read(id).features.map((f) => f.tag)

  /** How many of the fonts have each feature, and the names those give it. */
  const counts = new Map<string, { fonts: number; names: Set<string> }>()
  /** The sets of GPOS: not free, though the copy can't take them. */
  const positioned = new Set(targets.flatMap((id) => read(id).taken))
  for (const id of targets)
    for (const f of read(id).features) {
      const c = counts.get(f.tag) ?? { fonts: 0, names: new Set<string>() }
      c.fonts++
      if (f.name) c.names.add(f.name)
      counts.set(f.tag, c)
    }
  const present = [...counts.keys()].sort()

  // Only the sets that can be made from the features of these fonts.
  const recipes = RECIPES.filter((r) => (r.id === OWN ? present.length > 0 : targets.some((id) => canMake(needsOf(r), tagsOf(id)))))
  const chosen = recipes.filter((r) => choice.chosen.has(r.id))
  const optionsOf = (id: string) => choice.options[id] ?? AUTO
  const setOptions = (id: string, change: Partial<CopyOptions>) => set({ options: { ...choice.options, [id]: { ...optionsOf(id), ...change } } })
  const featuresOf = (r: Recipe) => (r.id === OWN ? choice.own : r.tags)

  // Proposed: the first stylistic sets that none of these fonts has, so that they are the same in all of them.
  const asked = new Set(chosen.map((r) => optionsOf(r.id).target).filter(Boolean))
  const free = SETS.filter((t) => !counts.has(t) && !positioned.has(t) && !asked.has(t))
  const autos = chosen.filter((r) => optionsOf(r.id).target === null)
  /** The set a recipe gets by itself; one not chosen yet, the first left by the others. */
  const freeFor = (id: string) => {
    const at = autos.findIndex((r) => r.id === id)
    return free[at < 0 ? autos.length : at] ?? ""
  }
  const copyOf = (r: Recipe): Copy => {
    const { target, other, name } = optionsOf(r.id)
    const tag = target ?? freeFor(r.id)
    const old = featuresOf(r)
    const twin = chosen.find((c) => c.id !== r.id && (optionsOf(c.id).target ?? freeFor(c.id)) === tag)
    const problem = other && tagProblem(tag) ? tagProblem(tag) : !tag ? "Each set is taken in at least one of these fonts: select one family, or choose a set." : twin ? `${twin.title} has this tag already.` : chosen.some((c) => featuresOf(c).includes(tag)) || old.includes(tag) ? `${tag} is one of the features to copy.` : null
    return { id: r.id, title: r.title, old, tag, name: isSet(tag) ? (name ?? (r.id === OWN ? "" : r.title)).trim() : "", needs: needsOf(r), problem }
  }
  const copies = chosen.map(copyOf)
  const all = [...new Set(copies.flatMap((c) => c.old))].sort()

  /** The copies a font gets, each with the features it has; or why none. */
  const effectOf = (id: number): { made: (Copy & { from: string[] })[]; reason?: string } => {
    const tags = tagsOf(id)
    const error = read(id).error
    if (error) return { made: [], reason: `Its features can't be read: ${error}` }
    if (!tags.length) return { made: [], reason: "No substitution features" }
    const possible = copies.map((c) => ({ ...c, from: c.old.filter((t) => tags.includes(t)) })).filter((c) => c.from.length && canMake(c.needs, tags))
    if (!possible.length) return { made: [], reason: copies.length > 1 ? "Without the features of these sets" : `Without ${(copies[0].needs.length ? copies[0].needs : all).join(" and ")}` }
    const made = possible.filter((c) => !c.problem && !tags.includes(c.tag))
    if (made.length) return { made }
    return { made, reason: possible[0].problem ?? `Already has ${possible.map((c) => c.tag).join(" and ")}` }
  }
  const changing = all.length ? targets.filter((id) => effectOf(id).made.length) : []
  const wrong = copies.find((c) => c.problem)
  const empty = copies.find((c) => !c.old.length)
  const open = (id: string) => () => {
    showPanel(true)
    set({ focus: id })
  }
  const missing: Missing | null = !targets.length
    ? noFontShown(props.clearFilters)
    : !copies.length
      ? { title: "No set is chosen", text: "Choose the sets to make: the panel lists those that the features of these fonts allow.", action: props.panelOpen ? undefined : { label: "Show the options", run: () => showPanel(true) } }
      : empty
        ? { title: "No feature is chosen", text: `Choose the features of "${empty.title}": the menu lists those of the fonts.`, action: { label: "Show it", run: open(empty.id) } }
        : wrong
          ? { title: `The new tag of "${wrong.title}" can't be used`, text: wrong.problem, action: { label: "Show it", run: open(wrong.id) } }
          : !changing.length
            ? { title: "Nothing to copy", text: `None of the ${plural(targets.length, "font")} ${where} has ${all.join(" or ")} without already having the new tag.` }
            : null

  const clear = () => {
    if (!choice.chosen.size) return false
    set({ chosen: new Set() })
    return true
  }
  /** A feature clicked in the table: it is the one to copy. */
  const pick = (tag: string) => {
    set({ chosen: new Set([OWN]), focus: OWN, own: [tag] })
    showPanel(true)
  }

  return props.frame({
    column: copies.length
      ? {
          tip: "The sets each font gets. Esc shows the features again",
          title: (
            <span className="flex min-w-0 items-center gap-1 text-foreground">
              <span className="truncate">What changes</span>
              <Button
                variant="invisible"
                size="sm"
                className="-my-1 px-1.5 text-muted-foreground"
                aria-label="Show the features"
                title="Choose no set, and show the features of each font again (Esc)"
                onClick={(e) => {
                  e.stopPropagation()
                  clear()
                }}
              >
                <XIcon />
              </Button>
            </span>
          ),
        }
      : { title: "Features", tip: "The substitution features of each font (GSUB). Click one to copy it" },
    cell: (f) => {
      if (!copies.length) {
        const { features, error } = read(f.id)
        if (!features.length) return { off: true, content: error ? `Its features can't be read: ${error}` : "No substitution features" }
        return { off: false, content: <LabelGroup labels={features.map((t) => ({ id: t.tag, text: t.tag, variant: "secondary", title: `${nameOf(t.tag)}${t.name ? ` (${t.name})` : ""}. Copy it`, onSelect: () => pick(t.tag) }))} /> }
      }
      const { made, reason } = all.length ? effectOf(f.id) : { made: [], reason: "Choose the features to copy" }
      if (reason) return { off: true, content: reason }
      return {
        off: false,
        content: (
          <LabelGroup
            labels={made.map((c) => {
              const without = c.old.filter((t) => !c.from.includes(t))
              return { id: c.id, text: `${c.from.join(" + ")} → ${c.tag}`, variant: "attention", title: `${c.title}${without.length ? `, without ${without.join(" and ")}` : ""}${choice.removeOld ? `. ${c.from.join(" and ")} removed` : ""}`, onSelect: open(c.id) }
            })}
          />
        ),
      }
    },
    onEscape: clear,
    panel: (
      <OperationsPanel
        title="Copy features"
        noun="set"
        subtitle="Under another tag, for the apps that don't support the original: Word has the stylistic sets, one at a time, but not the small caps of the font."
        widthKey="fontthings.features.panel"
        groups={[...new Set(recipes.map((r) => r.group))].map((g) => ({ title: g, operations: recipes.filter((r) => r.group === g) }))}
        words={(r) => featuresOf(r).map((t) => `${t} ${nameOf(t)}`).join(" ")}
        status={() => ({ checked: false, needed: false })}
        badge={(r) => {
          if (!choice.chosen.has(r.id)) return null
          const { tag, problem } = copyOf(r)
          return (
            <Badge variant={problem ? "danger" : "attention"} title={problem ?? `Its new tag is ${tag}`}>
              {tag && !(problem && !isSet(tag)) ? tag : "no tag"}
            </Badge>
          )
        }}
        nothing=""
        none="These fonts have no substitution features."
        chosen={new Set(chosen.map((r) => r.id))}
        // A box checked opens its set: its tag and its name are there.
        onChosen={(next) => {
          const added = [...next].filter((id) => !choice.chosen.has(id))
          set({ chosen: next, focus: added.length === 1 ? added[0] : choice.focus })
        }}
        focusId={choice.focus}
        onFocus={(focus) => set({ focus })}
        running={props.running}
        params={{}}
        onParam={() => {}}
        command={(r) => {
          const c = copyOf(r)
          return ["ftcli gsub copy-feature", ...c.old.map((t) => `-old ${t}`), `-new ${c.tag || "ss01"}`, c.name && `--ui-name "${c.name}"`, choice.removeOld && "--remove-old"].filter(Boolean).join(" ")
        }}
        result={(r) => {
          const c = copyOf(r)
          const { target, other, name } = optionsOf(r.id)
          const auto = target === null
          const taken = counts.get(c.tag)?.fonts ?? 0
          const help = c.problem && (!other || target) ? null : other ? "Up to 4 characters." : taken ? `${plural(taken, "font has", "fonts have")} it already: ${taken === 1 ? "it stays as it is" : "they stay as they are"}.` : `Free in ${targets.length === 1 ? "the font" : `all the ${targets.length} fonts`} ${where}.`
          const font = table.focused
          const from = font && canMake(c.needs, tagsOf(font.id)) ? c.old.filter((t) => tagsOf(font.id).includes(t)) : []
          return (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
              {r.id === OWN ? (
                <FormField as="div" className="grid-cols-[minmax(0,1fr)]" label="Features to copy">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button className="w-full justify-between">
                        <span className={cn("min-w-0 truncate font-normal", !c.old.length && "text-muted-foreground")}>{c.old.length ? c.old.map((t) => `${nameOf(t)} (${t})`).join(", ") : "Choose…"}</span>
                        <TriangleDownIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="max-h-96 min-w-(--radix-dropdown-menu-trigger-width) overflow-y-auto">
                      {present.map((t) => {
                        const { fonts, names } = counts.get(t)!
                        return (
                          <DropdownMenuChoice key={t} multiple checked={choice.own.includes(t)} onSelect={() => set({ own: choice.own.includes(t) ? choice.own.filter((o) => o !== t) : [...choice.own, t].sort(), chosen: new Set([...choice.chosen, OWN]) })}>
                            <span className="w-9 shrink-0 text-muted-foreground">{t}</span>
                            {/* The name the fonts give it, when they all give the same: a set can be another thing in each family. */}
                            <span className="truncate" title={[...names].join(", ") || undefined}>
                              {names.size === 1 ? [...names][0] : nameOf(t)}
                            </span>
                            {names.size > 1 && <span className="shrink-0 text-xs text-muted-foreground">{names.size} names</span>}
                            <Counter className="ml-auto">{fonts}</Counter>
                          </DropdownMenuChoice>
                        )
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </FormField>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {r.tags
                    .filter((t) => counts.has(t))
                    .map((t) => `${nameOf(t)} (${t}, ${plural(counts.get(t)!.fonts, "font")})`)
                    .join(" and ")}
                </p>
              )}

              <FormField as="div" className="grid-cols-[minmax(0,1fr)]" label="New tag" help={help ?? undefined}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button className="w-full justify-between">
                      <span className="min-w-0 truncate font-normal">{other ? "Other" : auto ? (c.tag ? `First free set (${c.tag})` : "No set is free") : `${nameOf(c.tag)} (${c.tag})`}</span>
                      <TriangleDownIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="max-h-96 min-w-(--radix-dropdown-menu-trigger-width) overflow-y-auto">
                    <DropdownMenuChoice checked={auto} onSelect={() => setOptions(r.id, { target: null, other: false })}>
                      <span className="w-9 shrink-0 text-muted-foreground">{auto ? c.tag : free[autos.length]}</span>
                      <span className="truncate">First free set</span>
                    </DropdownMenuChoice>
                    <DropdownMenuSeparator />
                    {SETS.map((t) => (
                      <DropdownMenuChoice key={t} checked={!other && !auto && t === c.tag} onSelect={() => setOptions(r.id, { target: t, other: false })}>
                        <span className="w-9 shrink-0 text-muted-foreground">{t}</span>
                        <span className="truncate">{nameOf(t)}</span>
                        {(counts.has(t) || positioned.has(t)) && <span className="ml-auto text-xs text-muted-foreground">{counts.has(t) ? `taken in ${plural(counts.get(t)!.fonts, "font")}` : "taken by positioning"}</span>}
                      </DropdownMenuChoice>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuChoice checked={other} onSelect={() => setOptions(r.id, { target: "", other: true })}>
                      Other…
                    </DropdownMenuChoice>
                  </DropdownMenuContent>
                </DropdownMenu>
                {other && <Input className="mt-1" autoFocus maxLength={4} value={target ?? ""} aria-label="Tag" placeholder="salt" onChange={(e) => setOptions(r.id, { target: e.target.value })} />}
                {help === null && <span className="text-xs text-destructive">{c.problem}</span>}
              </FormField>

              {isSet(c.tag) && (
                <FormField label="Name shown" help={`Apps such as InDesign show it in the place of "${nameOf(c.tag)}". Empty: no name.`}>
                  <Input value={name ?? (r.id === OWN ? "" : r.title)} placeholder="No name" onChange={(e) => setOptions(r.id, { name: e.target.value })} />
                </FormField>
              )}

              {c.old.length > 0 && font && (
                <Preview
                  font={font}
                  fonts={props.rows}
                  onFont={table.setFocusId}
                  title={c.old.map((t) => `${nameOf(t)} (${t})`).join(" and ")}
                  after={c.problem ? "With the copy on" : `With ${c.tag} on`}
                  absent={from.length ? null : `This font doesn't have ${c.needs.length ? c.needs.join(" and ") : c.old.join(" or ")}.`}
                  id={from.join(",")}
                  load={(id, text) => api.featuresDraw(id, text, from)}
                  sample={props.sample}
                  onSample={props.onSample}
                />
              )}
            </div>
          )
        }}
        foot={
          recipes.length > 0 && (
            <>
              <ChoiceField
                control={<Checkbox className="mt-0.5" checked={choice.removeOld} onCheckedChange={(v) => set({ removeOld: v === true })} />}
                label={all.length === 1 ? "Remove the original feature" : "Remove the original features"}
                help="Only the copies stay."
              />
              {choice.removeOld && <Banner variant="warning">{lost(all)}</Banner>}
            </>
          )
        }
        onClose={() => showPanel(false)}
      />
    ),
    footer: copies.length ? (changing.length ? `${plural(changing.length, "font")} to change of ${targets.length} ${where}` : `Nothing to copy in the ${plural(targets.length, "font")} ${where}`) : "Choose the sets to make",
    command: {
      label: "Copy features",
      icon: <CopyIcon />,
      missing,
      title: `${copies.length === 1 ? `Copy ${all.join(" and ")} to ${copies[0].tag}` : `Make ${plural(copies.length, "set")} (${copies.map((c) => c.tag).join(", ")})`} in ${plural(changing.length, "font")}`,
      fontIds: changing,
      copiesName: "features",
      note: choice.removeOld && <Banner variant="warning">{lost(all)}</Banner>,
    },
    onWrite: (outputDir, reorder, stamp, replace) => api.featuresApply(copies.map((c) => ({ old: c.old, new: c.tag, name: c.name, needs: c.needs })), choice.removeOld, changing, outputDir, reorder, stamp, replace),
    onDone: () => props.onChoice(noCopies),
  })
}

/** What removing the features takes away from the applications that support them. */
function lost(tags: string[]) {
  if (!tags.length) return "The apps that support the original features, such as InDesign, will no longer find them in these fonts."
  const names = tags.map((t) => `${nameOf(t)} (${t})`).join(" and ")
  return `The apps that support ${names}, such as InDesign, will no longer find ${tags.length === 1 ? "it" : "them"} in these fonts. Documents that use ${tags.length === 1 ? "it" : "them"} change.`
}
