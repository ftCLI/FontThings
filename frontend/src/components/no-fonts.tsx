import type { ReactNode } from "react"
import { ArrowLeftIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import type { Given } from "@/lib/api"

/**
 * A tool with a screen of its own opened from a folder without fonts for it: which ones it needs,
 * and the way back. Fonts are opened in FontThings only.
 */
export function NoFonts(props: { icon: ReactNode; folder: Given["folder"]; /** "No variable font": the title, before the folder. */ none: string; /** Which fonts it works on. */ needs: string; onBack: () => void }) {
  const { name, fonts } = props.folder
  return (
    <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center px-6 py-10 text-center">
      {props.icon}
      <h2 className="text-xl font-semibold">
        {props.none} in {name}
      </h2>
      <p className="mt-2 text-muted-foreground">
        {props.needs} {fonts > 1 ? `None of the ${fonts} fonts of this folder is one.` : fonts ? "The font of this folder is not one." : "This folder has no fonts."} Go back to open another folder or choose another tool.
      </p>
      <Button variant="primary" size="lg" className="mt-5" onClick={props.onBack}>
        <ArrowLeftIcon /> Back to FontThings
      </Button>
    </div>
  )
}
