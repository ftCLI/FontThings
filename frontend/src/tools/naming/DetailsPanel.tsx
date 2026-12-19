import { useEffect, useState } from "react"
import { AlertIcon, ChevronRightIcon, XIcon } from "@primer/octicons-react"
import { api, type DetailLine, type Details, type Snapshot } from "@/tools/naming/api"
import { Lines } from "@/tools/naming/OptionsPage"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer"

/**
 * The details of one font, now and after writing: every name record, the CFF names, the classes
 * and the flags. Read again whenever the project changes.
 */
export function DetailsPanel(props: { snap: Snapshot; rowId: number | null; onClose: () => void }) {
  const { snap, rowId } = props
  const [details, setDetails] = useState<Details | null>(null)
  const [width, setWidth] = usePanelWidth("fontthings.naming.details.width")
  const [onlyChanges, setOnlyChanges] = useState(() => localStorage.getItem("fontthings.naming.details.changes") === "1")
  const [allPlatforms, setAllPlatforms] = useState(() => localStorage.getItem("fontthings.naming.details.platforms") === "1")
  /** Sections opened or closed by hand: the compact ones start closed, the others open. */
  const [toggled, setToggled] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem("fontthings.naming.details.toggled") ?? "[]")))
  useEffect(() => localStorage.setItem("fontthings.naming.details.changes", onlyChanges ? "1" : "0"), [onlyChanges])
  useEffect(() => localStorage.setItem("fontthings.naming.details.platforms", allPlatforms ? "1" : "0"), [allPlatforms])
  useEffect(() => localStorage.setItem("fontthings.naming.details.toggled", JSON.stringify([...toggled])), [toggled])

  useEffect(() => {
    if (rowId === null) return setDetails(null)
    let live = true
    api
      .details(rowId)
      .then((d) => live && setDetails(d))
      .catch((e) => live && setDetails({ file: "", error: String(e) }))
    return () => {
      live = false
    }
  }, [snap, rowId])

  const row = snap.rows.find((r) => r.id === rowId)
  const otherPlatforms = details?.sections?.reduce((n, s) => n + s.lines.filter((l) => l.other_platform).length, 0) ?? 0
  const changes = details?.sections?.reduce((n, s) => n + s.lines.filter((l) => l.changed).length, 0) ?? 0

  return (
    // No more than half of the window, whatever the width asked for.
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-y border-l" style={{ width }} aria-label="Font details">
      <PanelResizer width={width} onResize={setWidth} />
      <div className="flex items-start gap-2 border-b px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold" title={row?.file}>
            {row?.file ?? "Details"}
          </h2>
          <div className="truncate text-xs text-muted-foreground">
            {row
              ? [...(details?.summary?.map(([k, v]) => (k === "Glyphs" ? `${v} glyphs` : v)) ?? []), row.family].join(" · ")
              : "Click a font to see its names and flags."}
          </div>
        </div>
        <Button variant="invisible" size="icon" className="-mr-2 size-7" onClick={props.onClose} aria-label="Close the details">
          <XIcon />
        </Button>
      </div>
      {row && (
        <div className="flex items-center gap-4 border-b px-4 py-2 text-xs">
          <label className="flex items-center gap-1.5">
            <Checkbox checked={onlyChanges} onCheckedChange={(v) => setOnlyChanges(v === true)} /> Only what changes
            <span className="text-muted-foreground tabular-nums">{changes}</span>
          </label>
          {otherPlatforms > 0 && (
            <label className="flex items-center gap-1.5">
              <Checkbox checked={allPlatforms} onCheckedChange={(v) => setAllPlatforms(v === true)} /> Other platforms
              <span className="text-muted-foreground tabular-nums">{otherPlatforms}</span>
            </label>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-3">
        {details?.error && <div className="mt-3 text-xs text-destructive select-text">{details.error}</div>}
        {row &&
          details?.sections?.map((s) => {
            const lines = s.lines.filter((l) => (allPlatforms || !l.other_platform) && (!onlyChanges || l.changed))
            const open = s.compact === toggled.has(s.title)
            const changed = s.lines.filter((l) => l.changed && (allPlatforms || !l.other_platform)).length
            return (
              <section key={s.title} className="border-b last:border-b-0">
                <button
                  className="flex w-full items-center gap-1.5 py-2 text-left font-medium"
                  onClick={() =>
                    setToggled((t) => {
                      const next = new Set(t)
                      if (next.has(s.title)) next.delete(s.title)
                      else next.add(s.title)
                      return next
                    })
                  }
                >
                  <ChevronRightIcon className={open ? "size-3.5 rotate-90" : "size-3.5"} />
                  {s.title}
                  <span className="ml-auto text-xs font-normal text-muted-foreground">
                    {changed ? `${changed} change${changed === 1 ? "" : "s"}` : "no changes"}
                  </span>
                </button>
                {open && (
                  <div className="pb-2 pl-5">
                    {s.note && <div className="mb-1 text-xs text-muted-foreground">{s.note}</div>}
                    {lines.length ? (
                      s.compact ? (
                        <CompactLines lines={lines} />
                      ) : (
                        <Lines lines={lines} />
                      )
                    ) : <div className="pb-1 text-xs text-muted-foreground">Nothing to show.</div>}
                  </div>
                )}
              </section>
            )
          })}
        {row &&
          details?.warnings?.map((w) => (
            <div key={w} className="mt-2 flex items-start gap-1.5 text-xs text-attention">
              <AlertIcon className="mt-px size-3 shrink-0" /> {w}
            </div>
          ))}
      </div>
    </aside>
  )
}

/** One line per value: the label, then the value cut to the width (whole in the tooltip). */
function CompactLines({ lines }: { lines: DetailLine[] }) {
  return (
    <div className="text-xs">
      {lines.map((l) => (
        <div key={l.label} className="flex gap-2 border-b py-1 last:border-b-0" title={l.changed ? `${l.old} → ${l.new}` : l.new}>
          <span className="w-2/5 shrink-0 truncate text-muted-foreground">{l.label}</span>
          <span className={l.changed ? "min-w-0 truncate font-semibold" : "min-w-0 truncate"}>
            {l.changed && l.old && <s className="mr-1 font-normal text-muted-foreground">{l.old}</s>}
            {l.new || (l.changed ? <span className="font-normal text-muted-foreground italic">removed</span> : "—")}
          </span>
        </div>
      ))}
    </div>
  )
}
