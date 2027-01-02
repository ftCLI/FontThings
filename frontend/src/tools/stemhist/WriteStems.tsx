import { useEffect, useState } from "react"
import { ChangesList } from "@/components/changes-list"
import { ChoiceField } from "@/components/form-field"
import { Banner } from "@/components/ui/banner"
import { Checkbox } from "@/components/ui/checkbox"
import { WriteDialog } from "@/components/write-dialog"
import { message, plural } from "@/tools/features/common"
import { stemhist, type Stemhist, type StemhistFont, type StemhistReview } from "./api"

/** What a write changes, font by font, and where it goes. */
export function WriteStems(props: { open: boolean; state: Stemhist; font: StemhistFont; onClose: () => void; onError: (text: string) => void; onWrite: (fontIds: number[] | null, outputDir: string | null, reorderTables: boolean, stamp: boolean) => void }) {
  const { open, state, font, onError } = props
  const [review, setReview] = useState<StemhistReview[] | null>(null)
  const [only, setOnly] = useState(false)
  const [tried, setTried] = useState(false)
  useEffect(() => {
    if (!open) return
    setReview(null)
    setOnly(false)
    setTried(false)
    let live = true
    stemhist.review().then(
      (r) => live && setReview(r),
      (e) => live && onError(message(e)),
    )
    return () => {
      live = false
    }
  }, [open, onError])
  const fonts = review && review.filter((f) => !only || f.id === font.id)
  const wrong = state.wrong.filter((w) => !only || w.id === font.id)
  return (
    <WriteDialog
      open={open}
      onOpenChange={(o) => !o && props.onClose()}
      missing={state.changed.length ? null : { title: "Nothing to write", text: "No font has changes waiting. The widths and the zones you choose wait here until Write." }}
      title={fonts?.length ? `Write ${plural(fonts.length, "font")}` : "Write"}
      description="The zones, the stem widths and the hints chosen. Undo takes the whole write back."
      folder={state.folder}
      copiesName="edited"
      action="Write"
      onWrite={(outputDir, save) => {
        setTried(true)
        if (!wrong.length) props.onWrite(only ? [font.id] : null, outputDir, save.reorderTables, save.stamp)
      }}
      onError={onError}
    >
      {wrong.length > 0 && (
        <Banner variant={tried ? "critical" : "warning"}>
          {wrong.length === 1 ? "A font can't be written like this:" : "Some fonts can't be written like this:"}
          <ul className="mt-1.5 max-h-24 list-disc overflow-auto pl-4 text-xs">
            {wrong.map((w) => (
              <li key={w.id}>{w.text}</li>
            ))}
          </ul>
        </Banner>
      )}
      {state.changed.length > 1 && state.changed.includes(font.id) && (
        <ChoiceField control={<Checkbox className="mt-0.5" checked={only} onCheckedChange={(v) => setOnly(v === true)} />} label={`Only ${font.file}`} help="The changes of the others keep waiting." />
      )}
      <ChangesList fonts={fonts} closed={(review?.length ?? 0) > 2} />
    </WriteDialog>
  )
}

