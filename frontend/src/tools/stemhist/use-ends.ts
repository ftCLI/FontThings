import { useEffect, useRef, useState } from "react"
import { stemhist, type StemhistFont } from "./api"
import type { EndsOf } from "./stems"

/** How many fonts are read at each call: the answer of a large folder comes a part at a time. */
const AT_ONCE = 40

/**
 * Where some letters of each font end, which name its zones. It is read when `wanted`, a part at a
 * time, and again when the fonts are others (`version`, `opened`): meanwhile what was read stays.
 */
export function useEnds(fonts: StemhistFont[], opened: string, version: number, wanted: boolean): EndsOf {
  const [read, setRead] = useState<{ of: string; ends: EndsOf }>({ of: opened, ends: new Map() })
  const ids = useRef<number[]>([])
  ids.current = fonts.map((f) => f.id)
  useEffect(() => {
    if (!wanted) return
    let live = true
    const ask = async () => {
      const all = ids.current
      for (let i = 0; i < all.length && live; i += AT_ONCE) {
        const some = await stemhist.edges(all.slice(i, i + AT_ONCE))
        if (!live) return
        setRead((r) => ({ of: opened, ends: new Map([...(r.of === opened ? r.ends : []), ...Object.entries(some).map(([id, e]) => [Number(id), e] as const)]) }))
      }
    }
    // Without them the zones have no name, and are shown all the same.
    ask().catch(() => undefined)
    return () => {
      live = false
    }
  }, [opened, version, wanted])
  return read.of === opened ? read.ends : NONE
}
const NONE: EndsOf = new Map()
