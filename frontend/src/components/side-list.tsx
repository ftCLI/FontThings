import type { ReactNode } from "react"
import { XIcon } from "@primer/octicons-react"
import { PanelResizer } from "@/components/ui/panel-resizer"
import { cn } from "@/lib/utils"

/** A list in the place of Details (Changes, Problems, the differences of a family): its title, a line that says what it lists, a row of controls. */
export function SideList(props: { title: string; text: string; width: number; onResize: (width: number) => void; onClose: () => void; controls?: ReactNode; children: ReactNode }) {
  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width: props.width }} aria-label={props.title}>
      <PanelResizer width={props.width} onResize={props.onResize} />
      <div className="flex shrink-0 items-start gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{props.title}</h2>
          <p className="text-xs text-muted-foreground">{props.text}</p>
        </div>
        <button className="-mr-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" onClick={props.onClose} aria-label="Close">
          <XIcon />
        </button>
      </div>
      {props.controls && <div className="flex shrink-0 items-center border-b px-4 py-2">{props.controls}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto">{props.children}</div>
    </aside>
  )
}

/** The file of a font in a side list: a click shows the font in the table. */
export function FontLink(props: { file: string; current?: boolean; className?: string; onClick: () => void }) {
  return (
    <button
      className={cn("min-w-0 truncate rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", props.current && "font-semibold", props.className)}
      title={`Show ${props.file} in the table`}
      aria-current={props.current || undefined}
      onClick={props.onClick}
    >
      {props.file}
    </button>
  )
}
