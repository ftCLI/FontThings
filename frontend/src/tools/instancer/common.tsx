// What the two pages of the Instancer share: where the new fonts go, their family, how an export went.
import { useState, type ReactNode } from "react"
import type { ReportMessage } from "@/components/report-bar"
import { FormField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogMessage, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import type { ConvertReport } from "@/lib/api"
import { joinPath } from "@/lib/utils"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path

/** Where the new fonts go: remembered. */
export type Output = { folder: string; overwrite: boolean; /** The folder is the one proposed: it follows the open folder. */ proposed: boolean }

/** The output of a page: `proposed` in the open folder until another one is chosen. */
export function useExportOutput(key: string, path: string, proposed: string) {
  const [output, setOutput] = useState<Output>(() => {
    let kept: Partial<Output> = {}
    try {
      kept = JSON.parse(localStorage.getItem(key) ?? "{}")
    } catch {
      // As at first.
    }
    const own = kept.proposed === false && Boolean(kept.folder?.trim())
    return { overwrite: kept.overwrite ?? true, proposed: !own, folder: own ? kept.folder! : joinPath(path, proposed) }
  })
  const change = (patch: Partial<Output>) =>
    setOutput((o) => {
      const next = { ...o, ...patch }
      localStorage.setItem(key, JSON.stringify(next))
      return next
    })
  return [output, change] as const
}

const size = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`)

/** How an export went, for the bar over the footer; with `sizes`, how large the fonts were and are. */
export function outcome(r: ConvertReport, what: string, sizes = false): ReportMessage {
  const parts = [`${r.converted} of ${plural(r.total, what)} made`]
  const known = sizes ? r.fonts.flatMap((f) => (f.sizes ? [f.sizes] : [])) : []
  if (known.length) parts.push(`${size(known.reduce((n, [was]) => n + was, 0))} → ${size(known.reduce((n, [, is]) => n + is, 0))}`)
  if (r.replaced) parts.push(`${plural(r.replaced, "file")} replaced`)
  if (r.cancelled) parts.push("stopped")
  if (r.failed) parts.push(`${r.failed} failed`)
  return { text: parts.join(" · "), error: r.failed > 0, undo: r.replaced > 0 && !r.failed }
}

export function Section(props: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2.5 border-b px-4 py-4 last:border-b-0">
      <h3 className="text-xs font-semibold text-muted-foreground">{props.title}</h3>
      {props.children}
    </section>
  )
}

/** The family of the new fonts: typed, or the one of the variable fonts when it is empty. */
export function FamilyName(props: { now: string; family: string; disabled: boolean; help?: string; onSet: (name: string) => Promise<string | null> }) {
  const { now } = props
  const [text, setText] = useState(now)
  const [refused, setRefused] = useState<string | null>(null)
  const commit = async () => {
    if (text.trim() !== now) setRefused(await props.onSet(text.trim()))
  }
  return (
    <FormField label="Family name" help={refused ? <span className="text-destructive">{refused}</span> : now ? "Empty it to take the family of the variable fonts." : (props.help ?? "Empty: the family of the variable fonts.")}>
      <Input
        value={text}
        placeholder={props.family}
        disabled={props.disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") void commit()
          else if (e.key === "Escape") setText(now)
        }}
      />
    </FormField>
  )
}

/** Asked before an export writes over files. */
export function ReplaceDialog(props: { open: boolean; /** "static font". */ what: string; paths: string[]; onClose: () => void; onReplace: () => void }) {
  const { paths, what } = props
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Replace {plural(paths.length, "file")}?</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <DialogMessage>
            {paths.length === 1 ? `A ${what} with this name is there already` : `${paths.length} ${what}s with these names are there already`}: {paths.slice(0, 3).map(baseName).join(", ")}
            {paths.length > 3 ? ` and ${paths.length - 3} more` : ""}. To keep them, choose “Add a number to the name” in Output.
          </DialogMessage>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="danger" onClick={props.onReplace}>
            Replace and export
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
