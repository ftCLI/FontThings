import { useEffect, useState } from "react"
import { LinkExternalIcon, QuestionIcon } from "@primer/octicons-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Kbd } from "@/components/ui/kbd"
import { layerOpen, typing } from "@/lib/keys"

/** The keys of a part of the app: each line is the keys ("Ctrl+Y, Ctrl+Shift+Z": two ways) and what they do. */
export type ShortcutGroup = { title: string; keys: [keys: string, does: string][] }
/** A page of the documentation, opened in the browser of the system. */
export type HelpLink = { label: string; url: string }

/**
 * Help, in the header: the list of the keys (also with "?") and the pages of the documentation.
 * The app gives its keys and its links; a new shortcut is added to its list.
 */
export function HelpMenu(props: { shortcuts: ShortcutGroup[]; links: HelpLink[]; onOpenLink: (url: string) => void }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || layerOpen()) return
      e.preventDefault()
      setOpen(true)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="invisible" size="icon" aria-label="Help" title="Help">
            <QuestionIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setOpen(true)}>
            Keyboard shortcuts <Kbd className="ml-auto">?</Kbd>
          </DropdownMenuItem>
          {props.links.length > 0 && <DropdownMenuSeparator />}
          {props.links.map((l) => (
            <DropdownMenuItem key={l.url} onSelect={() => props.onOpenLink(l.url)}>
              {l.label} <LinkExternalIcon className="ml-auto" />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <ShortcutsDialog open={open} onOpenChange={setOpen} groups={props.shortcuts} />
    </>
  )
}

/** The keys of the app, by part, in two columns: what they do on the left, the keys on the right. */
export function ShortcutsDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; groups: ShortcutGroup[] }) {
  // Two columns of about the same height: the groups stay whole and in their order, and the
  // second column starts where the taller of the two is the shortest.
  const sizes = props.groups.map((g) => g.keys.length + 1)
  const height = (from: number, to: number) => sizes.slice(from, to).reduce((a, b) => a + b, 0)
  const tallest = (at: number) => Math.max(height(0, at), height(at, sizes.length))
  const split = sizes.reduce((best, _, i) => (tallest(i + 1) < tallest(best) ? i + 1 : best), 1)
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>The keys of a table work when the table has the keyboard: click it, or go there with F6.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid max-h-[70vh] grid-cols-2 items-start gap-x-8 overflow-y-auto">
          {[props.groups.slice(0, split), props.groups.slice(split)].map((column, i) => (
            <div key={i} className="grid gap-4">
              {column.map((g) => (
                <section key={g.title}>
                  <h3 className="mb-1 text-xs font-semibold">{g.title}</h3>
                  {g.keys.map(([keys, does]) => (
                    <div key={keys + does} className="flex min-h-8 items-center gap-3 border-b py-1 last:border-b-0">
                      <span className="flex-1">{does}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {keys.split(", ").map((k) => (
                          <Kbd key={k}>{k}</Kbd>
                        ))}
                      </span>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          ))}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
