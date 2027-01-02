import { ArrowDownIcon, ArrowUpIcon } from "@primer/octicons-react"
import { Banner } from "@/components/ui/banner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { plural } from "@/tools/features/common"
import type { Font, Role } from "./api"
import { classOf, composed, outdated, ROLES, roleOf, type Doc } from "./family"

/** As a disabled button, which keeps the keyboard. */
const OFF = "cursor-default hover:bg-transparent active:bg-transparent"

/** What the names are made of: what each axis is, and the order of their words. Each change is a step of Undo. */
export function NamesDialog(props: { font: Font; doc: Doc; onClose: () => void; onChange: (label: string, doc: Doc) => void; onRenew: () => void; onValues: (tag: string) => void }) {
  const { font, doc, onChange } = props
  const axisOf = (tag: string) => font.axes.find((a) => a.tag === tag)!
  const old = outdated(font, doc)
  const words = doc.order.filter((t) => doc.names[t].length && roleOf(doc, t) !== "none")
  const shift = (tag: string, by: number) => {
    const other = words[words.indexOf(tag) + by]
    if (other) onChange(`The word of ${axisOf(tag).name} moved`, { ...doc, order: doc.order.map((t) => (t === tag ? other : t === other ? tag : t)) })
  }
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Names</DialogTitle>
          <DialogDescription>The name of an instance is made of the names of its values.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {old.length > 0 && (
            <Banner actions={<Button onClick={props.onRenew}>{`Name ${old.length === 1 ? "it" : `all ${old.length}`} from the axes`}</Button>}>
              {plural(old.length, "instance")} of the font {old.length === 1 ? "has" : "have"} a name that is not the one of {old.length === 1 ? "its" : "their"} values: “{old[0].name}” would be “{composed(font, doc, old[0].at).name}”.
            </Banner>
          )}
          <section className="grid gap-2">
            <h3 className="text-xs font-semibold">What each axis is</h3>
            {font.axes.map((a) => (
              <div key={a.tag} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {a.name} {a.name !== a.tag && <span className="text-xs text-muted-foreground">{a.tag}</span>}
                </span>
                <Select
                  className="w-44"
                  aria-label={`${a.name} in the names`}
                  value={roleOf(doc, a.tag)}
                  onChange={(e) => {
                    const role = e.target.value as Role
                    onChange(`${a.name} is ${ROLES.find(([r]) => r === role)![1].toLowerCase()}`, { ...doc, roles: { ...doc.roles, [a.tag]: role } })
                  }}
                >
                  {ROLES.map(([role, label]) => (
                    <option key={role} value={role}>
                      {label}
                    </option>
                  ))}
                </Select>
                <Button className="w-36" aria-label={`Values of ${a.name}`} onClick={() => props.onValues(a.tag)}>
                  {classOf(doc, a.tag) ? "Names, classes…" : "Names…"}
                </Button>
              </div>
            ))}
          </section>
          {words.length > 1 && (
            <section>
              <h3 className="mb-1 text-xs font-semibold">Order of the words</h3>
              <ol>
                {words.map((t, n) => (
                  <li key={t} className="flex h-8 items-center gap-1">
                    <span className="min-w-0 flex-1 truncate">
                      {axisOf(t).name}{" "}
                      <span className="text-xs text-muted-foreground">
                        {doc.names[t]
                          .filter((v) => !v.elidable)
                          .slice(0, 3)
                          .map((v) => v.name)
                          .join(", ")}
                      </span>
                    </span>
                    {/* At an end they keep the keyboard: aria-disabled. */}
                    <Button variant="invisible" size="sm" className={cn("px-1.5", n === 0 && OFF)} aria-label={`${axisOf(t).name} before`} title="Earlier in the names" aria-disabled={n === 0} onClick={() => shift(t, -1)}>
                      <ArrowUpIcon className={n === 0 ? "text-disabled-foreground" : undefined} />
                    </Button>
                    <Button variant="invisible" size="sm" className={cn("px-1.5", n === words.length - 1 && OFF)} aria-label={`${axisOf(t).name} after`} title="Later in the names" aria-disabled={n === words.length - 1} onClick={() => shift(t, 1)}>
                      <ArrowDownIcon className={n === words.length - 1 ? "text-disabled-foreground" : undefined} />
                    </Button>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Close</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
