import { Activity, Suspense, lazy, useCallback, useEffect, useRef, useState } from "react"
import App from "./App"
import { ErrorBoundary } from "@/components/error-boundary"
import { LeaveDialog, UNKNOWN, type Leaving, type LeaveWords } from "@/components/leave-dialog"
import { api, type Given } from "@/lib/api"
import type { OwnToolId } from "@/tools"

/** Read when first opened: FontThings starts without them. */
const SCREENS = {
  stemhist: lazy(() => import("./StemhistApp")),
  variable: lazy(() => import("./VariableApp")),
}
const QUIT: LeaveWords = { title: "Quit FontThings", doing: "quitting", go: "Quit", drop: "Quit and drop them", quits: true }

/**
 * The window: the page of FontThings or, in its place, a tool with a screen of its own. What was
 * opened stays as it was while it is hidden (its changes too); its effects stop, and with them
 * its keys and its questions to Python, and start again when it is shown. The fonts are those of
 * the folder open in FontThings: with another folder a tool starts again.
 */
export default function Root() {
  const [screen, setScreen] = useState<OwnToolId | null>(null)
  const [opened, setOpened] = useState<Partial<Record<OwnToolId, Given>>>({})
  const from = useRef<Element | null>(null)
  const open = useCallback(async (id: OwnToolId, fontId: number | null) => {
    const clicked = document.activeElement
    const given = await api.toolOpen(id, fontId)
    from.current = clicked
    setOpened((o) => ({ ...o, [id]: given }))
    setScreen(id)
  }, [])
  const back = useCallback(() => setScreen(null), [])
  // Back where the tool was opened from: nothing else would have the keyboard.
  useEffect(() => {
    if (screen === null && from.current instanceof HTMLElement) from.current.focus()
  }, [screen])

  // One question for the whole window, whichever tool is shown.
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  useEffect(() => {
    // The window was asked to close while work would be lost: it stays open, and this asks.
    const ask = () => {
      api.quitAsked().then(
        (u) => (u.fonts || u.writing ? setLeaving({ ...u, words: QUIT, go: api.quit }) : void api.quit()),
        () => setLeaving({ ...UNKNOWN, words: QUIT, go: api.quit }),
      )
    }
    window.addEventListener("fontthings:quit", ask)
    return () => window.removeEventListener("fontthings:quit", ask)
  }, [])

  return (
    <>
      <Activity mode={screen === null ? "visible" : "hidden"}>
        <App onTool={open} />
      </Activity>
      {(Object.entries(opened) as [OwnToolId, Given][]).map(([id, given]) => {
        const Screen = SCREENS[id]
        return (
          <Activity key={`${id}-${given.made}`} mode={screen === id ? "visible" : "hidden"}>
            <ErrorBoundary loses={id === "variable" ? "Variable fonts" : undefined}>
              <Suspense>
                <Screen from={{ folder: given.folder, onBack: back }} />
              </Suspense>
            </ErrorBoundary>
          </Activity>
        )
      })}
      <LeaveDialog leaving={leaving} unknown="An error keeps FontThings from telling if some changes wait for Write: if there are, they are dropped. To be sure, cancel and click Write where you made changes: it lists them." onClose={() => setLeaving(null)} />
    </>
  )
}
