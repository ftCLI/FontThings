import { useEffect, useState, type ReactNode } from "react"
import { SaveChoicesFields, useSaveChoices, type SaveChoices } from "@/components/save-options"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { api, isBrowserMode, type Folder } from "@/lib/api"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const joinPath = (folder: string, name: string) => folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Write the edits: over the fonts, or as copies in a folder, with the save options. */
export function WriteDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  folder: Folder
  count: number
  /** What writing changes, font by font: shown before the choices. */
  review?: ReactNode
  onWrite: (outputDir: string | null, save: SaveChoices) => void
  onError: (message: string) => void
}) {
  const [copies, setCopies] = useState(false)
  const [outputDir, setOutputDir] = useState("")
  const [save, setSave] = useSaveChoices()
  useEffect(() => {
    if (props.open) setOutputDir((d) => d || joinPath(props.folder.path, "edited"))
  }, [props.open, props.folder.path])
  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder()
      if (picked) setOutputDir(picked)
    } catch (e) {
      props.onError(message(e))
    }
  }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Write {plural(props.count, "changed font")}</DialogTitle>
          <DialogDescription>
            The edits are written with the operations of ftcli, in the same order for every font, and each font is saved once. The dialog closes at once:
            the progress is shown on the page, and the report in the log.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          {props.review}
          <label className="flex items-center gap-2.5">
            <Radio name="target" checked={!copies} onChange={() => setCopies(false)} />
            Overwrite the fonts
          </label>
          <label className="flex items-center gap-2.5">
            <Radio name="target" checked={copies} onChange={() => setCopies(true)} />
            Save copies in a folder (the subfolders are kept)
          </label>
          <div className="ml-6.5 flex gap-2">
            <Input className="font-mono text-xs" value={outputDir} disabled={!copies} onChange={(e) => setOutputDir(e.target.value)} />
            {!isBrowserMode() && (
              <Button disabled={!copies} onClick={browse}>
                Browse…
              </Button>
            )}
          </div>
          <SaveChoicesFields className="border-t pt-3" value={save} onChange={setSave} />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={copies && !outputDir.trim()} onClick={() => props.onWrite(copies ? outputDir.trim() : null, save)}>
            Write
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
