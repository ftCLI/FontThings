import { useEffect, useRef, useState, type ReactNode } from "react"
import { FilesThereFields, OutputTarget, REPLACE_KEY, SaveChoicesFields, useSaveChoices, type SaveChoices } from "@/components/save-options"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { api, type FilesThere } from "@/lib/api"
import { joinPath } from "@/lib/utils"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

/**
 * Why a command can't run yet. Its button is never disabled for it: the dialog it opens says what
 * is missing, and does it with a click when it can.
 */
export interface Missing {
  /** The title of the dialog: "Nothing to write". */
  title: string
  /** What is missing and how to get there, in a sentence or two. */
  text: ReactNode
  /** `warning` for something to solve first (name collisions); `info` when there is only nothing to do. */
  variant?: "info" | "warning"
  /** What gets there with a click: "Check 11 fonts", "Show the fonts that collide". The dialog closes. */
  action?: { label: ReactNode; run: () => void }
}

/** With no font shown a command has nothing to work on: the way on is to clear the filters (`showAll`). */
export const noFontShown = (showAll: () => void): Missing => ({
  title: "No font is shown",
  text: "The filters hide every font of the folder: the command goes to the fonts selected or, with none selected, to those shown.",
  action: { label: "Show every font", run: showAll },
})

/** What a dialog shows in the place of its fields when something is missing: the reason, Close and the way there. */
function MissingBody(props: { missing: Missing; onClose: () => void }) {
  const { missing } = props
  return (
    <>
      <DialogHeader>
        <DialogTitle>{missing.title}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <Banner variant={missing.variant ?? "info"}>{missing.text}</Banner>
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button>Close</Button>
        </DialogClose>
        {missing.action && (
          <Button
            variant="primary"
            onClick={() => {
              props.onClose()
              missing.action?.run()
            }}
          >
            {missing.action.label}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

/**
 * The dialog of a command with no dialog of its own (Convert, Export) when it can't run yet: open
 * while `missing` is given.
 */
export function MissingDialog(props: { missing: Missing | null; onClose: () => void }) {
  // The text stays while the dialog closes.
  const [last, setLast] = useState(props.missing)
  useEffect(() => {
    if (props.missing) setLast(props.missing)
  }, [props.missing])
  const missing = props.missing ?? last
  return (
    <Dialog open={props.missing !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="sm:max-w-md">{missing && <MissingBody missing={missing} onClose={props.onClose} />}</DialogContent>
    </Dialog>
  )
}

const FREE: FilesThere = { taken: [], originals: [] }

/**
 * The dialog of every write over the fonts (in FontThings: Fix, Outlines and glyphs, Vertical
 * metrics, Fonts, Naming; in Font Naming Assistant: Write): what is written, where (over the
 * fonts, or copies in a folder: OutputTarget) and how (SaveChoicesFields), Cancel and the command
 * on the right. A tool gives its title and what to know first (`children` over the choice,
 * `notes` under it); when nothing can be written it gives `missing`, and the dialog says that
 * instead.
 */
export function WriteDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  /** Why nothing can be written yet: shown in the place of the choices. */
  missing?: Missing | null
  /** The open folder, and the name of the folder inside it proposed for the copies ("fixed"). */
  folder: string
  copiesName: string
  /** The fonts written: the dialog says which of their copies are in the folder already. */
  fontIds: number[]
  /** What the copies keep, after "Save copies in a folder". */
  copiesNote?: string
  /** Over the choice of where to write: what changes, a choice of the tool. */
  children?: ReactNode
  /** Under it: what to know about a write there (`copies`: in a folder). */
  notes?: (copies: boolean) => ReactNode
  /** The name of the command on its button: "Write", "Apply". */
  action: string
  /** Another way on, between Cancel and the command ("Check first"). */
  secondary?: ReactNode
  /** The write runs with the dialog open (it shows the report afterwards): nothing can be changed meanwhile. */
  busy?: boolean
  onWrite: (outputDir: string | null, save: SaveChoices & { replace: boolean }) => void
  onError: (message: string) => void
}) {
  const [copies, setCopies] = useState(false)
  const [outputDir, setOutputDir] = useState("")
  const [save, setSave] = useSaveChoices()
  // A write asked without a folder for the copies: the field says so, the button stays.
  const [asked, setAsked] = useState(false)
  const { open, folder, copiesName } = props
  useEffect(() => {
    if (!open) return
    setOutputDir((d) => d || joinPath(folder, copiesName))
    setAsked(false)
  }, [open, folder, copiesName])
  const noFolder = copies && !outputDir.trim()
  const [there, setThere] = useState<FilesThere>(FREE)
  const [replace, setReplace] = useState(() => localStorage.getItem(REPLACE_KEY) !== "0")
  const target = copies && !props.missing ? outputDir.trim() : ""
  const fontsKey = props.fontIds.join(",")
  const look = () => api.copiesThere(fontsKey ? fontsKey.split(",").map(Number) : [], target)
  useEffect(() => {
    if (!open || !target) return setThere(FREE)
    let live = true
    // Not at each letter of a folder being typed.
    const timer = setTimeout(() => {
      look().then((t) => live && setThere(t), () => live && setThere(FREE))
    }, 150)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [open, target, fontsKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const looking = useRef(false)
  const write = async () => {
    if (noFolder) return setAsked(true)
    if (!copies) return props.onWrite(null, { ...save, replace })
    if (looking.current) return
    looking.current = true
    try {
      // Looked at again: a file is never replaced before the dialog has said that it is there.
      const now = await look()
      setThere(now)
      if (now.originals.length || now.taken.some((f) => !there.taken.includes(f))) return
      props.onWrite(target, { ...save, replace })
    } catch (e) {
      props.onError(e instanceof Error ? e.message : String(e))
    } finally {
      looking.current = false
    }
  }
  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {props.missing ? (
          <MissingBody missing={props.missing} onClose={() => props.onOpenChange(false)} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{props.title}</DialogTitle>
              {props.description && <DialogDescription>{props.description}</DialogDescription>}
            </DialogHeader>
            <DialogBody className="grid gap-3">
              {props.children}
              <OutputTarget
                copies={copies}
                onCopies={setCopies}
                folder={outputDir}
                onFolder={setOutputDir}
                onError={props.onError}
                copiesNote={props.copiesNote ?? "the subfolders are kept"}
                problem={
                  asked && noFolder
                    ? "Type the folder of the copies, or choose to overwrite the fonts."
                    : there.originals.length
                      ? "This is the folder of the fonts: choose another one for the copies, or choose to overwrite the fonts."
                      : null
                }
                disabled={props.busy}
              />
              {there.taken.length > 0 && (
                <FilesThereFields
                  taken={there.taken}
                  replace={replace}
                  onReplace={(value) => {
                    setReplace(value)
                    localStorage.setItem(REPLACE_KEY, value ? "1" : "0")
                  }}
                  disabled={props.busy}
                />
              )}
              {props.notes?.(copies)}
              <SaveChoicesFields className="border-t pt-3" value={save} onChange={setSave} disabled={props.busy} />
            </DialogBody>
            <DialogFooter>
              <DialogClose asChild>
                <Button disabled={props.busy}>Cancel</Button>
              </DialogClose>
              {props.secondary}
              <Button variant="primary" disabled={props.busy} onClick={() => void write()}>
                {there.taken.length > 0 && replace ? `Replace and ${props.action[0].toLowerCase()}${props.action.slice(1)}` : props.action}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
