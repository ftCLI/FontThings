import type { ReactNode } from "react"
import { PanelHeader } from "@/components/panel-header"
import { PanelResizer } from "@/components/ui/panel-resizer"
import { cn } from "@/lib/utils"

/** A list in the place of Details (Changes, the differences of a family): its title, a line that says what it lists, a row of controls. */
export function SideList(props: { title: string; text: string; width: number; onResize: (width: number) => void; onClose: () => void; controls?: ReactNode; children: ReactNode }) {
  return (
    <aside className="relative flex max-w-[50%] shrink-0 flex-col border-l" style={{ width: props.width }} aria-label={props.title}>
      <PanelResizer width={props.width} onResize={props.onResize} />
      <PanelHeader title={props.title} onClose={props.onClose}>
        {props.text}
      </PanelHeader>
      {props.controls && <div className="flex shrink-0 items-center border-b px-4 py-2">{props.controls}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto">{props.children}</div>
    </aside>
  )
}

/** The file of a font in a side list: a click shows the font in the table. */
export function FontLink(props: { file: string; current?: boolean; className?: string; onClick: () => void }) {
  return (
    <button
      className={cn("min-w-0 truncate rounded-sm text-left outline-none hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring", props.current && "font-semibold", props.className)}
      title={`Show ${props.file} in the table`}
      aria-current={props.current || undefined}
      onClick={props.onClick}
    >
      {props.file}
    </button>
  )
}
