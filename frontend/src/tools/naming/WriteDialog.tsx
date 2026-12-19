import { useEffect, useState } from "react"
import { AlertIcon } from "@primer/octicons-react"
import { api, isBrowserMode, type FontRow, type Snapshot } from "@/tools/naming/api"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { SaveChoicesFields, useSaveChoices, type SaveChoices } from "@/components/save-options"

const joinPath = (folder: string, name: string) => folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name

/**
 * Write the fonts that change (not the skipped ones): over the fonts or as copies in a folder. The dialog closes at
 * once: the page shows the progress, and the log the report of each font.
 */
export function WriteDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  snap: Snapshot
  count: number
  /** The selected rows, and how many of them would be written (checked and changed). */
  selectedIds: number[]
  selectedCount: number
  /** The rows to write whose font has edits waiting in Fonts (FontThings only). */
  waiting?: FontRow[]
  onWrite: (outputDir: string | null, ids: number[] | null, save: SaveChoices) => void
  onError: (message: string) => void
}) {
  const [copies, setCopies] = useState(false)
  const [save, setSave] = useSaveChoices()
  const [onlySelected, setOnlySelected] = useState(false)
  const selection = onlySelected && props.selectedIds.length > 0
  const count = selection ? props.selectedCount : props.count
  const [folder, setFolder] = useState("")
  const waiting = (props.waiting ?? []).filter((r) => !selection || props.selectedIds.includes(r.id))
  useEffect(() => {
    if (!props.open) return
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
  const write = () => {
    props.onOpenChange(false)
    props.onWrite(copies ? folder.trim() : null, selection ? props.selectedIds : null, save)
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Write {count} changed font{count === 1 ? "" : "s"}
          </DialogTitle>
          <DialogDescription>
            The new names, style flags and classes are written to the fonts that change. Skipped fonts and fonts that
            would not change are left as they are. The project files are saved first.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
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
            <Radio name="target" checked={!copies} onChange={() => setCopies(false)} />
            Overwrite the fonts
          </label>
          <label className="flex items-center gap-2.5">
            <Radio name="target" checked={copies} onChange={() => setCopies(true)} />
            Save copies in a folder
          </label>
          <div className="ml-6.5 flex gap-2">
            <Input className="font-mono text-xs" value={folder} disabled={!copies} onChange={(e) => setFolder(e.target.value)} />
            {!isBrowserMode() && (
              <Button disabled={!copies} onClick={browse}>
                Browse…
              </Button>
            )}
          </div>
          {!copies && waiting.length > 0 && (
            <div className="rounded-md border border-attention-border bg-attention-muted px-3 py-2 text-xs" role="note">
              <div className="flex gap-2">
                <AlertIcon className="mt-px shrink-0 text-attention" />
                <span>
                  {waiting.length === 1 ? "1 of these fonts has" : `${waiting.length} of these fonts have`} edits waiting in Fonts.
                  Writing here keeps them waiting, and the Write of Fonts will put them on top of what Naming writes. To keep the
                  values of Naming, take them back in Fonts (Changes) first.
                </span>
              </div>
              <ul className="mt-1.5 ml-6 max-h-24 list-disc overflow-auto pl-4 font-mono select-text">
                {waiting.map((r) => (
                  <li key={r.id}>{r.file}</li>
                ))}
              </ul>
            </div>
          )}
          <SaveChoicesFields className="border-t pt-3" value={save} onChange={setSave} />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" onClick={write} disabled={!count || (copies && !folder.trim())}>
            Write
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
