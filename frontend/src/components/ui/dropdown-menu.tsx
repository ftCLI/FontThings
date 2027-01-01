import * as React from "react"
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui"
import { CheckIcon, ChevronRightIcon } from "@primer/octicons-react"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"

const DropdownMenu = DropdownMenuPrimitive.Root
const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger
const DropdownMenuSub = DropdownMenuPrimitive.Sub

/** Primer's ActionMenu: 12 px corners, the floating-small shadow (its ring is the border), 8 px inside. */
export const menuContent =
  "z-50 min-w-48 overflow-y-auto rounded-xl bg-popover py-2 text-popover-foreground shadow-[var(--floating-shadow)] outline-none max-h-[var(--radix-dropdown-menu-content-available-height)]"
/** Primer's ActionList item: 32 px, 14 px text, 6 px corners, 8 px from the sides; grey icons. */
export const menuItem =
  "relative mx-2 flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm leading-5 outline-none select-none data-[highlighted]:bg-accent data-[state=open]:bg-accent active:bg-invisible-active data-[disabled]:pointer-events-none data-[disabled]:text-disabled-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg:not([class*='text-'])]:text-muted-foreground data-[disabled]:[&_svg]:text-disabled-foreground"
/** For what deletes: like the others at rest; red text and icon on a pale red fill when highlighted. */
export const menuItemDanger =
  "data-[highlighted]:bg-danger-muted data-[highlighted]:text-destructive data-[highlighted]:[&_svg:not([class*='text-'])]:text-destructive active:bg-danger-muted"
/** Primer's ActionList divider and group heading. */
export const menuSeparator = "mt-[7px] mb-2 h-px bg-border-muted"
export const menuLabel = "px-4 py-1.5 text-xs leading-[18px] font-semibold text-muted-foreground"

/**
 * An item that can be on, as in Primer's ActionList: one of several (`single`) has a check mark on the left
 * when it is the current one, and the others keep its room; what is on or off by itself (`multiple`) has a
 * check box, and the menu stays open. A screen reader hears which are on.
 */
export type ChoiceProps = { checked: boolean; multiple?: boolean; onSelect?: (event: Event) => void }
export const choiceProps = ({ multiple, onSelect }: Omit<ChoiceProps, "checked">) => ({
  role: multiple ? "menuitemcheckbox" : "menuitemradio",
  onSelect: (event: Event) => {
    if (multiple) event.preventDefault()
    onSelect?.(event)
  },
})
export function ChoiceMark({ checked, multiple }: ChoiceProps) {
  if (multiple) return <Checkbox checked={checked} tabIndex={-1} aria-hidden className="pointer-events-none" />
  return <CheckIcon className={checked ? undefined : "invisible"} />
}

type ItemProps = { variant?: "default" | "danger" }

function DropdownMenuContent({ className, sideOffset = 4, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content sideOffset={sideOffset} className={cn(menuContent, className)} {...props} />
    </DropdownMenuPrimitive.Portal>
  )
}

function DropdownMenuItem({ className, variant, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & ItemProps) {
  return <DropdownMenuPrimitive.Item className={cn(menuItem, variant === "danger" && menuItemDanger, className)} {...props} />
}

function DropdownMenuChoice({ className, checked, multiple, onSelect, children, ...props }: Omit<React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>, keyof ChoiceProps> & ChoiceProps) {
  return (
    <DropdownMenuPrimitive.CheckboxItem checked={checked} className={cn(menuItem, className)} {...props} {...choiceProps({ multiple, onSelect })}>
      <ChoiceMark checked={checked} multiple={multiple} />
      {children}
    </DropdownMenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuSubTrigger({ className, children, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger>) {
  return (
    <DropdownMenuPrimitive.SubTrigger className={cn(menuItem, className)} {...props}>
      {children}
      <ChevronRightIcon className="ml-auto" />
    </DropdownMenuPrimitive.SubTrigger>
  )
}

function DropdownMenuSubContent({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.SubContent>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.SubContent className={cn(menuContent, "max-h-80", className)} {...props} />
    </DropdownMenuPrimitive.Portal>
  )
}

function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return <DropdownMenuPrimitive.Label className={cn(menuLabel, className)} {...props} />
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return <DropdownMenuPrimitive.Separator className={cn(menuSeparator, className)} {...props} />
}

export {
  DropdownMenu,
  DropdownMenuChoice,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
}
