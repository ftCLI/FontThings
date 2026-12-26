import { useState } from "react"
import { PlusIcon } from "@primer/octicons-react"
import { OperationsPanel, type PanelOperation } from "@/components/operations-panel"
import { noFontShown, type Missing } from "@/components/write-dialog"
import { Badge } from "@/components/ui/badge"
import { LabelGroup } from "@/components/ui/label-group"
import { api } from "@/lib/api"
import { languageName, nameOf, plural, scriptName } from "./common"
import type { FeaturesPageProps } from "./FeaturesTool"
import { Preview } from "./preview"

type Language = PanelOperation & { group: string; fonts: number[]; missing: Set<string> }

/** The features of GPOS, which are not in the list of those to copy. */
const POSITIONS: Record<string, string> = { cpsp: "Capital spacing", kern: "Kerning", mark: "Accents on letters", mkmk: "Accents on accents" }
const inWords = (tag: string) => `${POSITIONS[tag] ?? nameOf(tag)} (${tag})`

/** Languages: those without some of the features the rest of the font has. A text in that language loses them. */
export function LanguagesPage(props: FeaturesPageProps & { chosen: Set<string>; onChosen: (chosen: Set<string>) => void }) {
  const { read, table, targets, where, showPanel } = props
  const [focusId, setFocusId] = useState<string | null>(null)

  const languages = new Map<string, Language>()
  for (const id of targets)
    for (const l of read(id).languages) {
      const known = languages.get(l.key) ?? { id: l.key, title: languageName(l), summary: `${l.key.split("/")[1]}, ${scriptName(l)} script`, group: scriptName(l), fonts: [], missing: new Set<string>(), description: [], scope: [], params: [] }
      known.fonts.push(id)
      l.missing.forEach((t) => known.missing.add(t))
      languages.set(l.key, known)
    }
  const list = [...languages.values()].sort((a, b) => a.group.localeCompare(b.group) || a.title.localeCompare(b.title))
  for (const l of list)
    l.description = [
      "An application gives a text the features of its language, or those of the script when the font doesn't name the language. This one is named, but without all of them: it gets those of the script it is without.",
      "The features it has stay as they are. The ligatures of Turkish and of the languages written like it are never added: they would hide the dot of the i.",
    ]
  const chosen = list.filter((l) => props.chosen.has(l.id))
  const missingIn = (id: number, key: string) => read(id).languages.find((l) => l.key === key)?.missing ?? []
  const changing = [...new Set(chosen.flatMap((l) => l.fonts))]

  const missing: Missing | null = !targets.length
    ? noFontShown(props.clearFilters)
    : !list.length
      ? { title: "Nothing to add", text: `In the ${plural(targets.length, "font")} ${where} every language has the features of its script.` }
      : !chosen.length
        ? { title: "No language is chosen", text: "Choose the languages in the panel: opened, each one shows the features it is without and what they change.", action: props.panelOpen ? undefined : { label: "Show the options", run: () => showPanel(true) } }
        : null

  return props.frame({
    column: { title: "Languages without some features", tip: "The languages where a text loses some features of the font. Click one to see which" },
    cell: (f) => {
      const { languages: own, error } = read(f.id)
      if (!own.length) return { off: true, content: error ? `Its features can't be read: ${error}` : "None" }
      return {
        off: false,
        content: (
          <LabelGroup
            labels={own.map((l) => ({
              id: l.key,
              text: languageName(l),
              variant: props.chosen.has(l.key) ? "attention" : "secondary",
              title: `Without ${l.missing.map(inWords).join(", ")}`,
              onSelect: () => {
                table.setFocusId(f.id)
                showPanel(true)
                setFocusId(l.key)
              },
            }))}
          />
        ),
      }
    },
    onEscape: () => {
      if (!props.chosen.size) return false
      props.onChosen(new Set())
      return true
    },
    panel: (
      <OperationsPanel
        title="Languages"
        noun="language"
        subtitle="Those where a text loses some features of the font. Some fonts do it on purpose: look at what changes first."
        widthKey="fontthings.features.panel"
        groups={[...new Set(list.map((l) => l.group))].map((g) => ({ title: g, operations: list.filter((l) => l.group === g) }))}
        words={(l) => `${l.id} ${[...l.missing].map(inWords).join(" ")}`}
        status={() => ({ checked: false, needed: false })}
        badge={(l) => (
          <Badge variant={props.chosen.has(l.id) ? "attention" : "secondary"} title={`${l.fonts.length} of the ${plural(targets.length, "font")} ${where}`}>
            {l.fonts.length} of {targets.length}
          </Badge>
        )}
        nothing=""
        none="Every language of these fonts has the features of its script."
        chosen={new Set(chosen.map((l) => l.id))}
        onChosen={props.onChosen}
        focusId={focusId}
        onFocus={setFocusId}
        running={props.running}
        params={{}}
        onParam={() => {}}
        result={(l) => {
          const font = table.focused
          return (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
              <p>Without {[...l.missing].sort().map(inWords).join(", ")}.</p>
              {font && (
                <Preview
                  font={font}
                  fonts={props.rows}
                  onFont={table.setFocusId}
                  title={`Text in ${l.title}`}
                  after="With all the features"
                  absent={missingIn(font.id, l.id).length ? null : `In this font ${l.title} has all the features.`}
                  id={l.id}
                  load={(id, text) => api.featuresDrawLanguage(id, text, l.id)}
                  sample={props.sample}
                  onSample={props.onSample}
                />
              )}
            </div>
          )
        }}
        onClose={() => showPanel(false)}
      />
    ),
    footer: chosen.length ? `${plural(changing.length, "font")} to change of ${targets.length} ${where}` : list.length ? "Choose the languages" : `Every language has its features in the ${plural(targets.length, "font")} ${where}`,
    command: {
      label: "Add features",
      icon: <PlusIcon />,
      missing,
      title: `Add the missing features to ${plural(chosen.length, "language")} in ${plural(changing.length, "font")}`,
      copiesName: "features",
    },
    onWrite: (outputDir, reorder, stamp) => api.featuresLanguages(chosen.map((l) => l.id), changing, outputDir, reorder, stamp),
    onDone: () => props.onChosen(new Set()),
  })
}
