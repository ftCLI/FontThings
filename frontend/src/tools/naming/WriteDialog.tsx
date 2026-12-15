import { useEffect, useState } from "react"
import { CircleCheck, CircleX, Minus, TriangleAlert } from "lucide-react"
import { api, isBrowserMode, type Snapshot, type WriteReport } from "@/tools/naming/api"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"

const joinPath = (folder: string, name: string) => folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name

/** Write the fonts that change (not the skipped ones): over the fonts or as copies in a folder, then the report. */
export function WriteDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  snap: Snapshot
  count: number
  /** The selected rows, and how many of them would be written (checked and changed). */
  selectedIds: number[]
  selectedCount: number
  onWritten: (snapshot: Snapshot) => void
  onError: (message: string) => void
}) {
  const [copies, setCopies] = useState(false)
  const [onlySelected, setOnlySelected] = useState(false)
  const selection = onlySelected && props.selectedIds.length > 0
  const count = selection ? props.selectedCount : props.count
  const [folder, setFolder] = useState("")
  const [writing, setWriting] = useState(false)
  const [report, setReport] = useState<WriteReport | null>(null)
  useEffect(() => {
    if (!props.open) return
    setReport(null)
    setFolder((f) => f || joinPath(props.snap.folder, "named"))
  }, [props.open, props.snap.folder])

  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder()
      if (picked) setFolder(picked)
    } catch (e) {
      props.onError(e instanceof Error ? e.message : String(e))
    }
  }
  const write = async () => {
    setWriting(true)
    try {
      const result = await api.write(copies ? folder.trim() : null, selection ? props.selectedIds : null)
      props.onWritten(result.snapshot)
      setReport(result.report)
    } catch (e) {
      props.onOpenChange(false)
      props.onError(e instanceof Error ? e.message : String(e))
    } finally {
      setWriting(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={(o) => !writing && props.onOpenChange(o)}>
      <DialogContent className="sm:max-w-xl">
        {report ? (
          <Report report={report} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                Write {count} changed font{count === 1 ? "" : "s"}
              </DialogTitle>
              <DialogDescription>
                The new names, style flags and classes are written to the fonts that change. Skipped fonts and fonts that
                would not change are left as they are. The project files are saved first.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              {props.selectedIds.length > 0 && (
                <label className="flex items-center gap-2.5 border-b pb-3">
                  <Checkbox checked={onlySelected} onCheckedChange={(v) => setOnlySelected(v === true)} />
                  Write only selected fonts
                  <span className="text-muted-foreground">
                    {props.selectedCount} of the {props.selectedIds.length} selected font{props.selectedIds.length === 1 ? "" : "s"}{" "}
                    {props.selectedCount === 1 ? "changes" : "change"}
                  </span>
                </label>
              )}
              <label className="flex items-center gap-2.5">
                <input type="radio" name="target" className="size-4 accent-primary" checked={!copies} onChange={() => setCopies(false)} />
                Overwrite the fonts
              </label>
              <label className="flex items-center gap-2.5">
                <input type="radio" name="target" className="size-4 accent-primary" checked={copies} onChange={() => setCopies(true)} />
                Save copies in a folder
              </label>
              <div className={cn("ml-6.5 flex gap-2", !copies && "opacity-50")}>
                <Input className="h-8 font-mono text-xs" value={folder} disabled={!copies} onChange={(e) => setFolder(e.target.value)} />
                {!isBrowserMode() && (
                  <Button variant="outline" size="sm" disabled={!copies} onClick={browse}>
                    Browse…
                  </Button>
                )}
              </div>
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline" disabled={writing}>
                  Cancel
                </Button>
              </DialogClose>
              <Button onClick={write} disabled={writing || !count || (copies && !folder.trim())}>
                {writing ? "Writing…" : "Write"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Report({ report }: { report: WriteReport }) {
  const parts = [
    `${report.written} written`,
    `${report.unchanged} unchanged`,
    report.failed ? `${report.failed} failed` : "",
    report.missing.length ? `${report.missing.length} missing` : "",
  ].filter(Boolean)
  return (
    <>
      <DialogHeader>
        <DialogTitle>{report.failed ? "Written, with errors" : "Done"}</DialogTitle>
        <DialogDescription>{parts.join(" · ")}</DialogDescription>
      </DialogHeader>
      <div className="max-h-80 overflow-auto rounded-md border">
        {report.fonts.map((f) => (
          <div key={f.file + f.out_file} className="flex gap-2.5 border-b px-3 py-2 last:border-b-0">
            {f.status === "saved" ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            ) : f.status === "failed" ? (
              <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" />
            ) : (
              <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <div className="min-w-0 flex-1 select-text">
              <div className="flex items-baseline gap-2">
                <span className="truncate">{f.file}</span>
                <span className="text-xs text-muted-foreground">{f.status === "saved" ? "written" : f.status}</span>
              </div>
              {f.status === "saved" && f.out_file && (
                <div className="truncate font-mono text-xs text-muted-foreground" title={f.out_file}>
                  {f.out_file}
                </div>
              )}
              {f.error && <div className="text-xs text-destructive">{f.error}</div>}
              {f.warnings.map((w) => (
                <div key={w} className="flex items-start gap-1 text-xs text-amber-700 dark:text-amber-500">
                  <TriangleAlert className="mt-px size-3 shrink-0" /> {w}
                </div>
              ))}
            </div>
          </div>
        ))}
        {report.missing.map((m) => (
          <div key={m} className="flex gap-2.5 border-b px-3 py-2 text-muted-foreground last:border-b-0">
            <CircleX className="mt-0.5 size-4 shrink-0" /> {m}: file not found
          </div>
        ))}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">Close</Button>
        </DialogClose>
      </DialogFooter>
    </>
  )
}
