import { useEffect, useRef } from "react"
import { layerOpen, nextRegion } from "@/lib/keys"

/** The keys of the whole window: Ctrl+O opens (`null`: nothing is opened here), F6 goes to the next part of the window. */
export function useWindowKeys(open: (() => void) | null, busy: boolean) {
  const openRef = useRef(open)
  openRef.current = open
  const busyRef = useRef(busy)
  busyRef.current = busy
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (layerOpen()) return
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault()
        if (!busyRef.current) openRef.current?.()
      } else if (e.key === "F6" && nextRegion(e.shiftKey)) e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
}
