import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Radio } from "@/components/ui/radio"
import { api, isBrowserMode } from "@/lib/api"
import { cn } from "@/lib/utils"

/** The folder of the new files of a tool (Converter, Variable fonts), typed or chosen. */
export function OutputFolder(props: { value: string; disabled?: boolean; className?: string; onChange: (folder: string) => void; onError: (message: string) => void }) {
  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder()
      if (picked) props.onChange(picked)
    } catch (e) {
      props.onError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className={cn("flex gap-2", props.className)}>
      <Input className="min-w-0 font-mono text-xs" value={props.value} placeholder="Folder" aria-label="Folder" title={props.value} disabled={props.disabled} onChange={(e) => props.onChange(e.target.value)} />
      {!isBrowserMode() && (
        <Button disabled={props.disabled} onClick={() => void browse()}>
          Browse…
        </Button>
      )}
    </div>
  )
}

/** What a tool that makes new files does with a name that is taken. */
export function TakenNames(props: { name: string; overwrite: boolean; disabled?: boolean; onChange: (overwrite: boolean) => void }) {
  const row = cn("flex items-center gap-2.5", props.disabled && "text-muted-foreground")
  return (
    <>
      <div className="mt-1 text-xs font-semibold text-muted-foreground">When a file with the same name is there</div>
      <label className={row}>
        <Radio name={props.name} checked={props.overwrite} disabled={props.disabled} onChange={() => props.onChange(true)} />
        Replace it
      </label>
      <label className={row}>
        <Radio name={props.name} checked={!props.overwrite} disabled={props.disabled} onChange={() => props.onChange(false)} />
        Add a number to the name
      </label>
    </>
  )
}
