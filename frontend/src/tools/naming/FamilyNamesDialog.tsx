import { useEffect, useState } from "react"
import { ArrowRightIcon, InfoIcon } from "@primer/octicons-react"
import { api, type FamilyNames, type Snapshot } from "@/tools/naming/api"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** The bar above the fonts table when some family names seem to hold a style word already. */
export function FamilyNamesBanner(props: { hints: FamilyNames; onReview: () => void; onDismiss: () => void }) {
  const { suggestions, proposals } = props.hints
  if (props.hints.dismissed || (!suggestions.length && !proposals.length)) return null
  const first = suggestions[0]
  const parts = [
    suggestions.length ? `${plural(suggestions.length, "family name")} already ${suggestions.length === 1 ? "contains" : "contain"} a style word` : "",
    proposals.length ? `${plural(proposals.length, "word")} could go in the styles mapping` : "",
  ].filter(Boolean)
  return (
    <div className="mx-4 mt-2 flex items-center gap-3 rounded-md border border-primary/30 bg-selection px-3 py-1.5">
      <InfoIcon className="size-4 shrink-0 text-accent-text" />
      <span className="min-w-0 flex-1 truncate">
        {parts.join(", and ")}
        {first && (
          <span className="text-muted-foreground">
            {" "}
            · for example {first.old} <ArrowRightIcon className="inline size-3" /> {first.new}
          </span>
        )}
      </span>
      <Button onClick={props.onReview}>
        Review…
      </Button>
      <Button variant="invisible" onClick={props.onDismiss} title="Hide until the folder is opened again">
        Dismiss
      </Button>
    </div>
  )
}

/** The suggestions in detail: the families to clean (checked by default) and the words for the styles mapping. */
export function FamilyNamesDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  hints: FamilyNames
  onDone: (snapshot: Snapshot, message: string) => void
  onError: (e: unknown) => void
}) {
  const { suggestions, proposals, kept } = props.hints
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [working, setWorking] = useState(false)
  // Apply asked with no family checked: the list says so, the button stays.
  const [asked, setAsked] = useState(false)
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const keys = suggestions.map((s) => s.key).join("\0")
  useEffect(() => {
    // Every suggestion starts checked: when the dialog opens, and when a word added to the
    // styles mapping brings new ones. The choices already made are kept.
    if (!props.open) {
      setSeen(new Set())
      setAsked(false)
      return
    }
    const fresh = suggestions.map((s) => s.key).filter((k) => !seen.has(k))
    if (!fresh.length) return
    setChosen((c) => new Set([...c, ...fresh]))
    setSeen((s) => new Set([...s, ...fresh]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open, keys])
  useEffect(() => {
    if (props.open && !suggestions.length && !proposals.length) props.onOpenChange(false)
  }, [props, suggestions.length, proposals.length])

  const act = async (call: () => Promise<Snapshot>, message: string, close: boolean) => {
    setWorking(true)
    try {
      const snapshot = await call()
      props.onDone(snapshot, message)
      if (close) props.onOpenChange(false)
    } catch (e) {
      props.onError(e)
    } finally {
      setWorking(false)
    }
  }
  const toggle = (key: string, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(key)
    else next.delete(key)
    setChosen(next)
  }
  // The words that take the place of none: these can go in the mapping together.
  const added = proposals.filter((p) => !p.replaces)
  const fonts = suggestions.filter((s) => chosen.has(s.key)).reduce((n, s) => n + s.rows.length, 0)

  return (
    <Dialog open={props.open} onOpenChange={(o) => !working && props.onOpenChange(o)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Clean family names</DialogTitle>
          <DialogDescription>
            Fonts without an OT family name keep weights, widths and optical sizes in the family name, and the assistant adds them again
            ("Barlow ExtraBold ExtraBold"). Only the words at the end of a family are suggested, when the font's classes, its
            PostScript name or the other fonts of the family confirm them. Nothing changes until you apply. Experimental.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {suggestions.length > 0 && (
            <section className="grid gap-1.5">
              <h3 className="font-semibold">Families</h3>
              <div className="rounded-md border">
                {suggestions.map((s) => (
                  <label key={s.key} className="flex gap-2.5 border-b px-3 py-2 last:border-b-0">
                    <Checkbox className="mt-0.5" checked={chosen.has(s.key)} onCheckedChange={(v) => toggle(s.key, v === true)} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span>{s.old}</span>
                        <ArrowRightIcon className="size-3.5 self-center text-muted-foreground" />
                        <span className="font-semibold">{s.new}</span>
                        <span className="text-xs text-muted-foreground">{plural(s.rows.length, "font")}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">{s.reasons.join(" · ")}</div>
                      {s.example.before !== s.example.after && (
                        <div className="text-xs text-muted-foreground">
                          {s.example.file}: <span className="line-through">{s.example.before}</span>{" "}
                          <ArrowRightIcon className="inline size-3" /> <span className="text-foreground">{s.example.after}</span>
                        </div>
                      )}
                    </div>
                  </label>
                ))}
              </div>
              {asked && !fonts && (
                <span role="alert" className="text-xs text-destructive">
                  Check the box of the families to clean.
                </span>
              )}
            </section>
          )}
          {proposals.length > 0 && (
            <section className="grid gap-1.5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-semibold">Words for the styles mapping</h3>
                {added.length > 1 && (
                  <Button
                    disabled={working}
                    onClick={() => act(() => api.acceptFamilyProposals(added.map((p) => p.key)), `${added.length} words added to the styles mapping`, false)}
                  >
                    Add all {added.length}
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                These words are not in the styles mapping, but the fonts that have them differ from the rest of the family in one
                class only, or in the optical size. Once the mapping has the word, the family can be cleaned. The mapping is the
                project's: every font of that class gets the word.
              </p>
              <div className="rounded-md border">
                {proposals.map((p) => (
                  <div key={p.key} className="flex items-center gap-3 border-b px-3 py-2 last:border-b-0">
                    <div className="min-w-0 flex-1">
                      <div>
                        “{p.word}” looks like {p.kind === "optical" ? "an optical size" : `${p.kind} ${p.value}`}
                        {p.replaces && <span className="text-muted-foreground"> (now {p.replaces})</span>}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        In {p.families.join(", ")} · {plural(p.rows.length, "font")}
                      </div>
                    </div>
                    <Button
                     
                      disabled={working}
                      onClick={() => act(() => api.acceptFamilyProposals([p.key]), `“${p.word}” added to the styles mapping`, false)}
                    >
                      {p.replaces ? `Use instead of ${p.replaces}` : "Add to the mapping"}
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          )}
          {kept.length > 0 && (
            <details className="text-xs text-muted-foreground">
              <summary>{plural(kept.length, "word")} left in the family</summary>
              <ul className="mt-1 list-disc pl-5 select-text">
                {kept.map((k) => (
                  <li key={k}>{k}</li>
                ))}
              </ul>
            </details>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button disabled={working}>
              Close
            </Button>
          </DialogClose>
          {suggestions.length > 0 && (
            <Button
              variant="primary"
              disabled={working}
              onClick={() => (fonts ? act(() => api.applyFamilyNames([...chosen]), `Family cleaned in ${plural(fonts, "font")}`, !proposals.length) : setAsked(true))}
            >
              {fonts ? `Apply to ${plural(fonts, "font")}` : "Apply"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
