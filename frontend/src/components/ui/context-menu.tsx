import * as React from "react"
import { ContextMenu as ContextMenuPrimitive } from "radix-ui"
import { ChevronRightIcon } from "@primer/octicons-react"
import { cn } from "@/lib/utils"
import { ChoiceMark, choiceProps, type ChoiceProps, menuContent, menuItem, menuItemDanger, menuSeparator } from "@/components/ui/dropdown-menu"

const ContextMenu = ContextMenuPrimitive.Root
const ContextMenuTrigger = ContextMenuPrimitive.Trigger
const ContextMenuSub = ContextMenuPrimitive.Sub

function ContextMenuContent({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content className={cn(menuContent, "max-h-[var(--radix-context-menu-content-available-height)]", className)} {...props} />
    </ContextMenuPrimitive.Portal>
  )
}

function ContextMenuItem({ className, variant, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Item> & { variant?: "default" | "danger" }) {
  return <ContextMenuPrimitive.Item className={cn(menuItem, variant === "danger" && menuItemDanger, className)} {...props} />
}

function ContextMenuChoice({ className, checked, multiple, onSelect, children, ...props }: Omit<React.ComponentProps<typeof ContextMenuPrimitive.CheckboxItem>, keyof ChoiceProps> & ChoiceProps) {
  return (
    <ContextMenuPrimitive.CheckboxItem checked={checked} className={cn(menuItem, className)} {...props} {...choiceProps({ multiple, onSelect })}>
      <ChoiceMark checked={checked} multiple={multiple} />
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  )
}

function ContextMenuSubTrigger({ className, children, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.SubTrigger>) {
  return (
    <ContextMenuPrimitive.SubTrigger className={cn(menuItem, className)} {...props}>
      {children}
      <ChevronRightIcon className="ml-auto" />
    </ContextMenuPrimitive.SubTrigger>
  )
}

function ContextMenuSubContent({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.SubContent>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.SubContent className={cn(menuContent, "max-h-80", className)} {...props} />
    </ContextMenuPrimitive.Portal>
  )
}

function ContextMenuSeparator({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return <ContextMenuPrimitive.Separator className={cn(menuSeparator, className)} {...props} />
}

export {
  ContextMenu,
  ContextMenuChoice,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
}
