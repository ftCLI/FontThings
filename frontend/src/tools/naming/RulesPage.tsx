import { useState } from "react"
import { AlertIcon } from "@primer/octicons-react"
import { cn } from "@/lib/utils"
import type { MappingEntry, MappingKind, Options, Snapshot } from "@/tools/naming/api"
import { OPTION_SECTIONS, OptionsSection, PreviewPanel, sectionChanged } from "@/tools/naming/OptionsPage"
import { missingWords, StylesSection, WORD_KINDS, WORDS_INTRO } from "@/tools/naming/StylesPage"

/**
 * The rules the names are built with, for the whole family: the words of each weight, width, slope
 * and optical size, then how the names are put together, next to the names one font gets.
 */
export function RulesPage(props: {
  snap: Snapshot
  onMapping: (kind: MappingKind, entries: MappingEntry[]) => Promise<boolean>
  onResetMapping: (kind: MappingKind) => void
  onOptions: (options: Options) => Promise<boolean>
}) {
  const { snap } = props
  const [current, setCurrent] = useState<string>("weights")
  const kind = WORD_KINDS.find((k) => k.kind === current)
  const item = (id: string, title: string, end: React.ReactNode) => (
    <button
      key={id}
      onClick={() => setCurrent(id)}
      aria-current={current === id ? "true" : undefined}
      className={cn(
        "relative flex h-8 w-full items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring",
        current === id && "bg-nav-selected font-semibold",
      )}
    >
      {current === id && <span className="absolute top-1 bottom-1 -left-2 w-1 rounded-md bg-primary" />}
      <span className="flex-1 truncate">{title}</span>
      {end}
    </button>
  )
  const title = "px-2 py-1.5 text-xs font-semibold text-muted-foreground"
  return (
    // Where the preview has no room next to the rule it goes under it.
    <div className="@container flex min-h-0 flex-1">
      <nav className="flex w-52 shrink-0 flex-col overflow-y-auto border-r px-2 py-3" aria-label="Rules">
        <div className={title}>Words of the styles</div>
        {WORD_KINDS.map((k) =>
          item(
            k.kind,
            k.title,
            <>
              {missingWords(k.kind, snap).length > 0 && (
                <span title="Some fonts have a class without words" className="text-attention">
                  <AlertIcon />
                </span>
              )}
              <span className="text-xs font-normal text-muted-foreground tabular-nums">{snap.mapping[k.kind].length}</span>
            </>,
          ),
        )}
        <div className={cn(title, "mt-3")}>How names are built</div>
        {OPTION_SECTIONS.map((s) => item(s.id, s.title, sectionChanged(s, snap) && <span className="size-2 rounded-full bg-primary" title="Changed from the defaults" />))}
        <p className="mt-auto px-2 pt-4 text-xs text-muted-foreground">{kind ? WORDS_INTRO : "Saved in ftCLI_files/assistant_options.json, the file that ftcli assistant commit reads too."}</p>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col @5xl:flex-row">
        <div className="@container min-h-0 min-w-0 flex-1 overflow-auto px-6 py-4">
          {kind ? <StylesSection key={kind.kind} {...kind} snap={snap} onSet={props.onMapping} onReset={props.onResetMapping} /> : <OptionsSection id={current} snap={snap} onSet={props.onOptions} />}
        </div>
        <PreviewPanel snap={snap} />
      </div>
    </div>
  )
}
