import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { layerOpen } from "@/lib/keys"
import { cn } from "@/lib/utils"

/** How long the pointer rests on something before its tooltip shows, in ms (Primer's `medium` delay). */
const DELAY = 400
const GAP = 4
const EDGE = 8
/** A longer tooltip that shows by itself, on the way of the keyboard, would cover the page: its start. */
const BRIEF = 160
const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

type Tip = { anchor: HTMLElement; text: string; by: "pointer" | "keyboard"; x: number | null; cut?: boolean }

/** The whole sentences or lines that start a long text, then how to read the rest. */
function brief(text: string): string {
  if (text.length <= BRIEF * 1.5) return text
  const ends = [...text.matchAll(/[.:](?=\s)|\n/g)].map((m) => m.index + (m[0] === "\n" ? 0 : 1)).filter((i) => i <= BRIEF)
  const start = ends.length ? text.slice(0, ends[ends.length - 1]) : `${text.slice(0, BRIEF).replace(/\s\S*$/, "")}…`
  return `${start}\nF1: all of it`
}

/** The tooltip of an element, or "" when it only says what is read there already, whole. */
function textOf(el: HTMLElement, title: string): string {
  const same = title.trim() === (el instanceof HTMLInputElement ? el.value : (el.textContent ?? "")).trim()
  const cut = [el, ...el.querySelectorAll<HTMLElement>("*")].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible")
  return same && !cut ? "" : title.trim()
}

const titled = (root: HTMLElement) => [...(root.title ? [root] : []), ...root.querySelectorAll<HTMLElement>("[title]")].filter((e) => e.tagName !== "IFRAME" && e.title && e.getClientRects().length > 0)
const join = (els: HTMLElement[]) => [...new Set(els.map((e) => textOf(e, e.title)).filter(Boolean))].join("\n")

/**
 * What the tooltips say about the control that has the keyboard: its own, those of the texts in it, and
 * those of what stands around it alone (a value in a box with a reason). In a line marked
 * `data-tip-scope` (a value of the panel) also the one of its label, which is no control.
 */
function tipOf(el: HTMLElement): string {
  let around = el
  while (around.parentElement && around.parentElement !== document.body && around.parentElement.querySelectorAll(FOCUSABLE).length === 1) around = around.parentElement
  const line = el.closest<HTMLElement>("[data-tip-scope]")
  const labels = line ? titled(line).filter((e) => !e.closest(FOCUSABLE) && !e.querySelector(FOCUSABLE)) : []
  return join([...new Set([...labels, ...titled(around)])])
}

/**
 * Primer's Tooltip for every `title` of the app, in the place of the one of the browser, which only the
 * pointer opens: a rest of the pointer or the keyboard on a control shows it; Esc, a click or typing hides it.
 * F1 shows it again (all of a long one, which the keyboard shows only the start of) and, in a table of fonts, shows what the tooltips of the current row say.
 * A tool only gives `title`: a screen reader still reads it from there. One layer, in App.
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const shown = useRef(tip)
  shown.current = tip
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let timer = 0
    let keyboard = false
    // The element under the pointer: its title is emptied while it is there, or the browser would show it too.
    let over: { el: HTMLElement; title: string } | null = null
    const hide = () => {
      window.clearTimeout(timer)
      setTip(null)
    }
    // Its title can change while the pointer is on it.
    const watch = new MutationObserver(() => {
      if (!over) return
      const now = over.el.getAttribute("title")
      if (now === "") return
      over.title = now ?? ""
      if (now !== null) over.el.title = ""
      const { el, title } = over
      setTip((t) => (t?.anchor !== el || t.by !== "pointer" ? t : title ? { ...t, text: title } : null))
    })
    const leave = () => {
      watch.disconnect()
      if (over?.title && over.el.getAttribute("title") === "") over.el.title = over.title
      over = null
    }
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !(e.target instanceof Element)) return
      // The pointer can go on the tooltip, to read it or copy from it.
      if (box.current?.contains(e.target)) return
      const el = e.target.closest<HTMLElement>("[title]")
      if (el === over?.el && el) return
      const was = over !== null
      leave()
      if (was || shown.current?.by === "pointer") hide()
      window.clearTimeout(timer)
      if (!(el instanceof HTMLElement) || el.tagName === "IFRAME" || !el.title) return
      over = { el, title: el.title }
      el.title = ""
      watch.observe(el, { attributes: true, attributeFilter: ["title"] })
      const x = e.clientX
      timer = window.setTimeout(() => {
        const text = over?.el === el && el.isConnected ? textOf(el, over.title) : ""
        if (text) setTip({ anchor: el, text, by: "pointer", x })
      }, DELAY)
    }
    const onOut = (e: PointerEvent) => {
      if (e.relatedTarget) return
      leave()
      if (shown.current?.by !== "keyboard") hide()
    }
    const show = (el: HTMLElement, whole: boolean) => {
      // The title of what is under the pointer is back while it is read.
      const held = over
      if (held) held.el.title = held.title
      const text = tipOf(el)
      if (held) held.el.title = ""
      window.clearTimeout(timer)
      const said = whole ? text : brief(text)
      setTip(text ? { anchor: el, text: said, by: "keyboard", x: null, cut: said !== text } : null)
    }
    const onFocus = (e: FocusEvent) => {
      if (keyboard && e.target instanceof HTMLElement && e.target.getAttribute("role") !== "dialog" && e.target.getAttribute("role") !== "grid") show(e.target, false)
      else if (shown.current?.by === "keyboard") hide()
    }
    const onBlur = () => shown.current?.by === "keyboard" && hide()
    const onDown = () => {
      keyboard = false
      hide()
    }
    const onKey = (e: KeyboardEvent) => {
      if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return
      keyboard = true
      if (e.key === "F1") {
        e.preventDefault()
        const at = document.activeElement
        if (shown.current && !shown.current.cut) return hide()
        if (!(at instanceof HTMLElement) || at === document.body) return
        const row = at.getAttribute("role") === "grid" && !layerOpen() ? document.getElementById(at.getAttribute("aria-activedescendant") ?? "") : null
        if (!row) return show(at, true)
        // Not the button of its menu.
        const text = join(titled(row).filter((e) => !e.hasAttribute("aria-haspopup")))
        if (text) setTip({ anchor: row, text, by: "keyboard", x: row.getBoundingClientRect().left + 160 })
      } else if (shown.current) hide()
    }
    const onScroll = () => shown.current && (shown.current.by === "pointer" ? hide() : setTip((t) => t && { ...t }))
    // What the tooltip is about can go away by itself.
    const gone = window.setInterval(() => shown.current && !shown.current.anchor.isConnected && hide(), 300)
    document.addEventListener("pointerover", onOver, true)
    document.addEventListener("pointerout", onOut, true)
    document.addEventListener("pointerdown", onDown, true)
    document.addEventListener("focusin", onFocus)
    document.addEventListener("focusout", onBlur)
    document.addEventListener("keydown", onKey, true)
    document.addEventListener("scroll", onScroll, true)
    window.addEventListener("blur", hide)
    return () => {
      leave()
      hide()
      window.clearInterval(gone)
      document.removeEventListener("pointerover", onOver, true)
      document.removeEventListener("pointerout", onOut, true)
      document.removeEventListener("pointerdown", onDown, true)
      document.removeEventListener("focusin", onFocus)
      document.removeEventListener("focusout", onBlur)
      document.removeEventListener("keydown", onKey, true)
      document.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("blur", hide)
    }
  }, [])

  // Under what it is about, in its middle; over it where there is no room, and never out of the window.
  useLayoutEffect(() => {
    const el = box.current
    if (!tip || !el) return
    const at = tip.anchor.getBoundingClientRect()
    const { width, height } = el.getBoundingClientRect()
    // On something wide (a row) it stays by the pointer.
    const middle = tip.x !== null && at.width > 250 ? tip.x : at.left + at.width / 2
    el.style.left = `${Math.max(EDGE, Math.min(middle - width / 2, window.innerWidth - width - EDGE))}px`
    const under = at.bottom + GAP
    el.style.top = `${under + height > window.innerHeight - EDGE ? Math.max(EDGE, at.top - height - GAP) : under}px`
  }, [tip])

  if (!tip) return null
  // In a table it lets the pointer through, to the row under it.
  const through = tip.anchor.closest("[role=grid]") !== null
  return createPortal(
    <div
      ref={box}
      role="tooltip"
      // A screen reader has it from the title already.
      aria-hidden
      className={cn(
        "fixed top-0 left-0 z-60 max-h-[60vh] w-max max-w-[250px] overflow-hidden rounded-md bg-tooltip px-2 py-1 text-xs leading-[1.625] break-words whitespace-pre-line text-tooltip-foreground select-text motion-safe:transition-opacity motion-safe:duration-100 motion-safe:starting:opacity-0",
        through ? "pointer-events-none" : "pointer-events-auto",
        !tip.text.includes("\n") && "text-center text-balance",
      )}
    >
      {tip.text}
    </div>,
    document.body,
  )
}
