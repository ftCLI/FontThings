/** macOS has the Command key where the other systems have Ctrl. */
export const isMac = typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)

const MAC: Record<string, string> = { Ctrl: "⌘", Shift: "⇧", Alt: "⌥" }
/** The order of the modifiers on macOS: ⌥⇧⌘, then the key. */
const ORDER = ["Alt", "Shift", "Ctrl"]

/** A shortcut as this computer names it: "Ctrl+Shift+Z", on macOS "⇧⌘Z". The texts are written with Ctrl. */
export function keyText(chord: string): string {
  if (!isMac) return chord
  const parts = chord.split("+")
  const key = parts.pop() ?? ""
  return [...parts].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).map((m) => MAC[m] ?? m).join("") + key
}

/** Whether the keyboard is in a field: a key that is a letter there is not a shortcut. */
export function typing(target: EventTarget | null = document.activeElement): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)
}

/** A menu or a dialog is open: the shortcuts of the page wait. */
export const layerOpen = () => !!document.querySelector("[role=menu],[role=dialog]")

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const shown = (el: HTMLElement) => el.getClientRects().length > 0

/**
 * The regions of the window, in the order F6 goes through them: the header, the list of the
 * tools, the toolbar of the page (`data-region`), its table of fonts, its side panel, its footer.
 */
const REGIONS = "header, nav, [data-region], [role=grid], aside, footer"

/** Where the keyboard goes in a region: the region itself when it takes the keys (a table), else its first control. */
function entry(region: HTMLElement): HTMLElement | null {
  if (region.tabIndex >= 0) return region
  return [...region.querySelectorAll<HTMLElement>(FOCUSABLE)].find(shown) ?? null
}

/** F6 (back with Shift): the keyboard goes to the next region of the window. False when there is none. */
export function nextRegion(back: boolean): boolean {
  const regions = [...document.querySelectorAll<HTMLElement>(REGIONS)].filter((r) => shown(r) && !r.closest("[role=dialog]") && entry(r))
  // A region inside another (the tabs in the header, the title of a panel) is part of it.
  const outer = regions.filter((r) => !regions.some((o) => o !== r && o.contains(r)))
  if (!outer.length) return false
  const at = outer.findIndex((r) => r.contains(document.activeElement))
  const next = at < 0 ? outer[back ? outer.length - 1 : 0] : outer[(at + (back ? -1 : 1) + outer.length) % outer.length]
  entry(next)?.focus()
  return true
}
