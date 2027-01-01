import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogMessage, DialogTitle } from "@/components/ui/dialog"
import type { Unsaved } from "@/lib/api"

const countFonts = (n: number) => `${n} font${n === 1 ? "" : "s"}`

/** What would be lost; `unknown` when it couldn't be told: it is asked all the same. */
export type Losing = Unsaved & { unknown?: boolean }
/** What is left, in words; `quits`: only quitting waits for the font being written. */
export type LeaveWords = { title: string; doing: string; go: string; drop: string; quits?: boolean }
export type Leaving = Losing & { words: LeaveWords; go: () => void | Promise<unknown> }
export const UNKNOWN: Losing = { fonts: 0, writing: false, unknown: true }

/** Asked before the fonts are left with edits that wait for Write, or while fonts are written. */
export function LeaveDialog(props: { leaving: Leaving | null; /** What to say when what waits can't be told. */ unknown: string; onClose: () => void }) {
  // Quitting waits for the font that is being written: until then the dialog stays, and says so.
  const [going, setGoing] = useState(false)
  // The last question stays while the dialog closes, so that its text doesn't go first.
  const last = useRef(props.leaving)
  if (props.leaving) last.current = props.leaving
  const l = last.current
  if (!l) return null
  const words = l.words
  // Where is said only when it is not in FontThings alone.
  const elsewhere = l.where?.some((w) => w.title !== "FontThings")
  return (
    <Dialog open={!!props.leaving} onOpenChange={(o) => !o && !going && props.onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {words.title}
            {l.unknown ? "?" : l.fonts ? " and drop the changes?" : " while fonts are written?"}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          <DialogMessage>
            {l.unknown && props.unknown}
            {l.fonts > 0 && (
              <>
                The changes of {elsewhere ? l.where!.map((w) => `${countFonts(w.fonts)} in ${w.title}`).join(" and ") : countFonts(l.fonts)} wait for Write: {words.doing} drops them. The fonts are not touched.
              </>
            )}
            {l.fonts > 0 && l.writing && " "}
            {l.writing && "Fonts are being written now: the writing stops after the font it is on, and the fonts not yet written stay as they are."}
          </DialogMessage>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button disabled={going}>Cancel</Button>
          </DialogClose>
          <Button
            variant="danger"
            disabled={going}
            onClick={() => {
              // Only quitting takes a while (the font being written): the rest goes on at once.
              if (!words.quits) {
                props.onClose()
                return void l.go()
              }
              setGoing(true)
              Promise.resolve(l.go())
                .catch(() => {})
                .finally(() => {
                  setGoing(false)
                  props.onClose()
                })
            }}
          >
            {going && l.writing ? "Finishing the font…" : l.fonts ? words.drop : words.go}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
