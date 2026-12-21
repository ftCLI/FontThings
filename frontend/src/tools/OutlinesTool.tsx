import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertIcon,
  CheckCircleIcon,
  ChecklistIcon,
  DashIcon,
  PencilIcon,
  RedoIcon,
  SearchIcon,
  SyncIcon,
  UndoIcon,
  XCircleIcon,
  XIcon,
} from "@primer/octicons-react";
import { FormatMenu, isVariable, kindOf } from "@/components/format-menu";
import { Badge, Counter } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { JobBar } from "@/components/job-bar";
import {
  SaveChoicesFields,
  useSaveChoices,
  type SaveChoices,
} from "@/components/save-options";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Radio } from "@/components/ui/radio";
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer";
import {
  api,
  isBrowserMode,
  type Folder,
  type GlyphDrawing,
  type GlyphDrawings,
  type OutlinesCommand,
  type OutlinesResult,
  type OutlinesState,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { ParamInput } from "./FixTool";

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** How an item of a command is counted: "3 glyphs", "1 mapping". */
const unitOf = (c: OutlinesCommand, n: number) =>
  c.unit === "font" ? "" : plural(n, c.unit);

type Rows = { id: number; file: string; result: OutlinesResult | undefined }[];

/**
 * Outlines and glyphs: the commands that change the outlines, the glyphs and the character map,
 * checked on copies of the fonts shown (only the commands chosen, only what was not checked
 * yet), applied in the order of the list; each Apply is one step of Undo.
 */
export function OutlinesTool(props: {
  folder: Folder;
  onChanged: () => void;
  onShowLog: () => void;
}) {
  const { folder, onChanged, onShowLog } = props;
  const [state, setState] = useState<OutlinesState | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [focusId, setFocusId] = useState<string | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  // The fonts shown: the filter, the kinds of file and variable or static (the Format menu).
  const [filter, setFilter] = useState("");
  const [kinds, setKinds] = useState<Set<string>>(new Set());
  const [axes, setAxes] = useState<"variable" | "static" | null>(null);
  const [toast, setToast] = useState<{
    text: string;
    error: boolean;
    undo: boolean;
  } | null>(null);
  const running = Boolean(state?.job?.running);
  const lastReport = useRef<OutlinesState["report"]>(null);

  const call = useCallback(async (fn: () => Promise<OutlinesState>) => {
    try {
      const s = await fn();
      setState(s);
      return s;
    } catch (e) {
      setToast({ text: message(e), error: true, undo: false });
      return null;
    }
  }, []);

  useEffect(() => {
    void call(api.outlinesState);
  }, [folder.path, call]);

  // While a check or an Apply runs, ask for its progress; when it ends, the folder may have changed.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const s = await api.outlinesState();
      setState(s);
      if (!s.job?.running) onChanged();
    }, 250);
    return () => clearInterval(timer);
  }, [running, onChanged]);

  // The message after an Apply: how it went, and Undo.
  useEffect(() => {
    const report = state?.report;
    if (!report || report === lastReport.current) return;
    lastReport.current = report;
    const failed = report.failed ? ` · ${report.failed} failed` : "";
    const text = report.saved
      ? `${report.saved} of ${plural(report.total, "font")} changed${failed}`
      : `Nothing to change${failed}`;
    setToast({
      text,
      error: report.failed > 0,
      undo: report.saved > 0 && report.overwrite,
    });
  }, [state?.report]);

  useEffect(() => {
    if (!toast || toast.error) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const travel = useCallback(
    async (back: boolean) => {
      setToast(null);
      if (await call(back ? api.outlinesUndo : api.outlinesRedo)) onChanged();
    },
    [call, onChanged],
  );

  // Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, not while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]"))
        return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey && state?.undo) {
        e.preventDefault();
        void travel(true);
      } else if ((key === "y" || (key === "z" && e.shiftKey)) && state?.redo) {
        e.preventDefault();
        void travel(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state?.undo, state?.redo, travel]);

  const commands = state?.catalog ?? [];
  const shown = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    return folder.fonts
      .filter(
        (f) =>
          (!kinds.size || kinds.has(kindOf(f))) &&
          (!axes || isVariable(f) === (axes === "variable")),
      )
      .filter((f) =>
        words.every((w) =>
          `${f.file} ${f.format} ${f.family} ${f.style}`
            .toLowerCase()
            .includes(w),
        ),
      );
  }, [folder.fonts, filter, kinds, axes]);
  const shownIds = useMemo(() => shown.map((f) => f.id), [shown]);
  const rowsOf = useCallback(
    (id: string): Rows =>
      shown.map((f) => ({
        id: f.id,
        file: f.file,
        result: state?.results[String(f.id)]?.[id],
      })),
    [shown, state?.results],
  );
  const needed = useMemo(
    () =>
      Object.fromEntries(
        commands.map((c) => [
          c.id,
          rowsOf(c.id)
            .filter((r) => r.result?.status === "needed")
            .map((r) => r.id),
        ]),
      ),
    [commands, rowsOf],
  );
  /** The fonts shown on which a command was not checked yet. */
  const notChecked = useMemo(
    () =>
      Object.fromEntries(
        commands.map((c) => [
          c.id,
          rowsOf(c.id)
            .filter((r) => !r.result)
            .map((r) => r.id),
        ]),
      ),
    [commands, rowsOf],
  );
  const focused = commands.find((c) => c.id === focusId) ?? commands[0];
  const chosen = [...selected];
  // Apply goes to the fonts that a chosen command changes, and to those where one was not checked.
  const fontIds = [
    ...new Set(
      chosen.flatMap((id) => [
        ...(needed[id] ?? []),
        ...(notChecked[id] ?? []),
      ]),
    ),
  ].sort((a, b) => a - b);
  const changingFonts = new Set(chosen.flatMap((id) => needed[id] ?? [])).size;
  const uncheckedFonts = [
    ...new Set(chosen.flatMap((id) => notChecked[id] ?? [])),
  ];
  const uncheckedCommands = chosen.filter((id) => notChecked[id]?.length);
  const groups = [...new Set(commands.map((c) => c.group))];
  const filtered = Boolean(filter.trim() || kinds.size || axes);
  const check = (again = false) =>
    call(() => api.outlinesCheck(chosen, shownIds, again));

  if (!state)
    return (
      <div className="grid h-full place-items-center text-muted-foreground">
        Reading the commands…
      </div>
    );

  const row = (c: OutlinesCommand) => {
    const rows = rowsOf(c.id);
    const n = needed[c.id]?.length ?? 0;
    const errors = rows.filter((r) => r.result?.status === "error").length;
    const checked = rows.filter((r) => r.result).length;
    const allNa = checked > 0 && rows.every((r) => r.result?.status === "n/a");
    const changed = state.changed.includes(c.id);
    const missing = rows.find((r) => r.result?.status === "missing")?.result
      ?.reason;
    return (
      <div
        key={c.id}
        onClick={() => setFocusId(c.id)}
        className={cn(
          "flex gap-3 border-b px-4 py-2.5",
          focused?.id === c.id ? "bg-selection" : "hover:bg-accent",
        )}
      >
        <Checkbox
          className="mt-0.5"
          checked={selected.has(c.id)}
          disabled={running}
          aria-label={`Apply ${c.title}`}
          onClick={(e) => e.stopPropagation()}
          onCheckedChange={(v) => {
            const next = new Set(selected);
            if (v === true) next.add(c.id);
            else next.delete(c.id);
            setSelected(next);
          }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="font-semibold">{c.title}</span>
            <code className="font-mono text-xs text-muted-foreground">
              {c.cli}
            </code>
          </div>
          <div className="text-muted-foreground">{c.summary}</div>
          {c.params.length > 0 && (
            <div
              className="mt-3 grid max-w-2xl gap-3"
              onClick={(e) => e.stopPropagation()}
            >
              {c.params.map((p) => (
                <ParamInput
                  key={p.name}
                  param={p}
                  value={state.params[c.id]?.[p.name]}
                  disabled={running}
                  onChange={(v) =>
                    call(() => api.outlinesSetParam(c.id, p.name, v))
                  }
                />
              ))}
            </div>
          )}
          {missing && (
            <div className="mt-1 text-xs text-muted-foreground">{missing}</div>
          )}
        </div>
        <div className="flex shrink-0 items-start gap-1.5">
          {c.scope.map((s) => (
            <Badge key={s} variant="secondary">
              {s === "Static" ? "Static fonts" : s}
            </Badge>
          ))}
          {errors > 0 && (
            <Badge variant="danger">{plural(errors, "error")}</Badge>
          )}
          {changed && checked === 0 ? (
            <Badge
              variant="attention"
              title="Its values changed after the check"
            >
              changed: check again
            </Badge>
          ) : (
            checked > 0 &&
            !missing &&
            (allNa ? (
              <Badge variant="secondary">not applicable</Badge>
            ) : n > 0 ? (
              <Badge variant="attention">
                {n} of {plural(rows.length, "font")}
              </Badge>
            ) : (
              errors === 0 && <Badge variant="success">nothing to change</Badge>
            ))
          )}
          {checked > 0 && checked < rows.length && (
            <Badge variant="secondary">
              {rows.length - checked} not checked
            </Badge>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <div className="relative w-72 min-w-28 shrink">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Filter by file, family, style or format"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Filter fonts"
          />
        </div>
        <FormatMenu
          fonts={folder.fonts}
          kinds={kinds}
          onKinds={setKinds}
          axes={axes}
          onAxes={setAxes}
        />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {filtered
            ? `${shown.length} of ${plural(folder.fonts.length, "font")}`
            : plural(folder.fonts.length, "font")}
        </span>
        <Button
          aria-label="Undo"
          disabled={running || !state.undo}
          title={
            state.undo ? `Undo: ${state.undo} (Ctrl+Z)` : "Nothing to undo"
          }
          onClick={() => travel(true)}
        >
          <UndoIcon /> <span className="max-[1199px]:hidden">Undo</span>
        </Button>
        <Button
          aria-label="Redo"
          disabled={running || !state.redo}
          title={
            state.redo ? `Redo: ${state.redo} (Ctrl+Y)` : "Nothing to redo"
          }
          onClick={() => travel(false)}
        >
          <RedoIcon /> <span className="max-[1199px]:hidden">Redo</span>
        </Button>
        {running ? null : !selected.size ? (
          <Button
            variant="primary"
            disabled
            title="Check the box of the commands to check: only those run, on the fonts shown"
          >
            <ChecklistIcon /> Check
          </Button>
        ) : uncheckedFonts.length ? (
          <Button
            variant="primary"
            title="The commands checked run on copies of the fonts in memory: nothing is written until you apply"
            onClick={() => check()}
          >
            <ChecklistIcon /> Check{" "}
            {plural(uncheckedCommands.length, "command")} on{" "}
            {plural(uncheckedFonts.length, "font")}
          </Button>
        ) : (
          <Button
            disabled={!shown.length}
            title="Run the commands checked again on the fonts shown"
            onClick={() => check(true)}
          >
            <SyncIcon /> Check again
          </Button>
        )}
      </div>
      {state.job?.running && (
        <JobBar
          doing={state.job.kind === "check" ? "Checking" : "Applying"}
          job={state.job}
          stop={
            state.job.kind === "check"
              ? {
                  title: "Stop the check?",
                  kept: "The fonts checked so far are not kept: the next check starts again from the first.",
                  current: "",
                  left: "",
                  button: "Stop",
                }
              : {
                  title: "Stop applying?",
                  kept: "The fonts already saved stay, and Undo puts them back.",
                  current: "The one being changed is finished first.",
                  left: "{n} are not changed.",
                  button: "Stop",
                }
          }
          onPause={(paused) => call(() => api.outlinesPause(paused))}
          onStop={() => call(api.outlinesCancel)}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto">
          {groups.map((g) => (
            <div key={g}>
              <div className="sticky top-0 z-10 border-b bg-muted px-4 py-1.5 text-xs font-semibold text-muted-foreground">
                {g}
              </div>
              {commands.filter((c) => c.group === g).map(row)}
            </div>
          ))}
        </div>
        {focused && (
          <OutlinesPanel
            command={focused}
            rows={rowsOf(focused.id)}
            checked={rowsOf(focused.id).some((r) => r.result)}
            params={state.params[focused.id] ?? {}}
          />
        )}
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="flex items-center gap-1">
          <span className="text-muted-foreground">
            {plural(selected.size, "command")} selected
          </span>
          {selected.size > 0 && (
            <Button
              variant="invisible"
              size="sm"
              className="px-1.5 text-muted-foreground"
              aria-label="Clear selection"
              title="Clear selection"
              disabled={running}
              onClick={() => setSelected(new Set())}
            >
              <XIcon />
            </Button>
          )}
        </span>
        <span className="text-muted-foreground">
          {plural(changingFonts, "font")} will change
          {uncheckedFonts.length
            ? ` · ${uncheckedFonts.length} not checked`
            : ""}
        </span>
        <div className="flex-1" />
        <Button
          variant="primary"
          disabled={running}
          title={
            selected.size ? undefined : "Check the box of the commands to apply"
          }
          onClick={() =>
            selected.size
              ? setApplyOpen(true)
              : setToast({
                  text: "Check the box of the commands to apply first.",
                  error: false,
                  undo: false,
                })
          }
        >
          <PencilIcon /> Apply {plural(selected.size, "command")}…
        </Button>
      </footer>

      {toast && (
        <div
          role="status"
          className={cn(
            "absolute bottom-16 left-1/2 z-50 flex max-w-xl -translate-x-1/2 items-center gap-3 rounded-md px-4 py-2 shadow-[var(--floating-shadow)]",
            toast.error ? "bg-danger-emphasis text-white" : "bg-bar text-white",
          )}
        >
          <span className="select-text">{toast.text}</span>
          {toast.undo && (
            <button
              className="shrink-0 rounded-sm font-semibold underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white"
              onClick={() => travel(true)}
            >
              Undo
            </button>
          )}
          {toast.error && (
            <>
              <button
                className="shrink-0 rounded-sm font-semibold underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white"
                onClick={() => {
                  setToast(null);
                  onShowLog();
                }}
              >
                Show log
              </button>
              <button onClick={() => setToast(null)} aria-label="Close">
                <XIcon className="size-4" />
              </button>
            </>
          )}
        </div>
      )}

      <ApplyDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        folder={folder}
        commands={commands.filter((c) => selected.has(c.id))}
        fontIds={fontIds}
        unchecked={uncheckedFonts.length}
        shown={shown.length}
        onCheckFirst={() => {
          setApplyOpen(false);
          void check();
        }}
        waiting={state.waiting}
        onApply={(outputDir, save) => {
          setApplyOpen(false);
          void call(() =>
            api.outlinesApply(
              commands.filter((c) => selected.has(c.id)).map((c) => c.id),
              fontIds,
              outputDir,
              save.reorderTables,
              save.stamp,
            ),
          );
        }}
        onError={(text) => setToast({ text, error: true, undo: false })}
      />
    </div>
  );
}

/** The focused command: what it does, what the check found in each font, a glyph before and after. */
function OutlinesPanel(props: {
  command: OutlinesCommand;
  rows: Rows;
  checked: boolean;
  params: Record<string, unknown>;
}) {
  const { command: c, rows } = props;
  const [width, setWidth] = usePanelWidth("fontthings.outlines.panel");
  const changing = rows.filter((r) => r.result?.status === "needed");
  const errors = rows.filter((r) => r.result?.status === "error");
  const same = rows.filter((r) => r.result?.status === "ok").length;
  const na = rows.filter((r) => r.result?.status === "n/a");
  const [openFont, setOpenFont] = useState<number | null>(null);
  const [glyph, setGlyph] = useState<{ font: number; name: string } | null>(
    null,
  );
  const [drawing, setDrawing] = useState<
    GlyphDrawings | "loading" | string | null
  >(null);
  const drawable = c.unit === "glyph" && c.id !== "font.remove-glyphs";
  const first = changing[0];
  const shownFont = openFont ?? first?.id ?? null;

  // A new command, or new results: the first glyph changed in the first font is drawn.
  const firstKey =
    drawable && first?.result?.items[0]
      ? `${first.id}:${first.result.items[0]}`
      : "";
  useEffect(() => {
    setOpenFont(null);
    setGlyph(
      firstKey
        ? {
            font: Number(firstKey.split(":")[0]),
            name: firstKey.slice(firstKey.indexOf(":") + 1),
          }
        : null,
    );
  }, [c.id, firstKey]);

  const paramsKey = JSON.stringify(props.params);
  useEffect(() => {
    if (!glyph || !drawable) {
      setDrawing(null);
      return;
    }
    let live = true;
    setDrawing("loading");
    api
      .outlinesGlyph(glyph.font, c.id, glyph.name)
      .then((d) => {
        if (live) setDrawing(d);
      })
      .catch((e) => {
        if (live) setDrawing(message(e));
      });
    return () => {
      live = false;
    };
  }, [glyph, c.id, drawable, paramsKey]);

  const command = ["ftcli", c.cli, "FOLDER"].join(" ");
  return (
    <aside
      className="relative max-w-[50%] shrink-0 border-l"
      style={{ width }}
      aria-label="Command details"
    >
      <PanelResizer width={width} onResize={setWidth} />
      <div className="h-full overflow-y-auto px-5 py-4">
        <h2 className="text-base font-semibold">{c.title}</h2>
        <p className="mt-1 select-text">{c.description[0]}</p>
        <div className="mt-1 grid gap-1.5 text-muted-foreground select-text">
          {c.description.slice(1).map((d, i) =>
            d.startsWith("• ") ? (
              <p key={i} className="flex gap-1.5 pl-1">
                <span>•</span>
                <span>{d.slice(2)}</span>
              </p>
            ) : (
              <p key={i}>{d}</p>
            ),
          )}
        </div>
        {drawable && glyph && (
          <section className="mt-4">
            <h3 className="mb-1 text-xs font-semibold text-muted-foreground">
              {glyph.name}{" "}
              <span className="font-normal">
                · {rows.find((r) => r.id === glyph.font)?.file}
              </span>
            </h3>
            {drawing === "loading" || drawing === null ? (
              <div className="grid h-40 place-items-center rounded-md border text-muted-foreground">
                Drawing…
              </div>
            ) : typeof drawing === "string" ? (
              <div className="rounded-md border border-danger-border bg-danger-muted px-3 py-2 text-destructive">
                {drawing}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <GlyphView
                  title="Now"
                  d={drawing.before}
                  other={drawing.after}
                  upm={drawing.upm}
                />
                <GlyphView
                  title="After"
                  d={drawing.after}
                  other={drawing.before}
                  upm={drawing.upm}
                  after
                />
              </div>
            )}
          </section>
        )}
        {props.checked && (
          <section className="mt-4">
            <h3 className="mb-1 text-xs font-semibold text-muted-foreground">
              Fonts
            </h3>
            {changing.map(({ id, file, result }) => {
              const open = shownFont === id;
              return (
                <div key={id} className="border-b py-1.5">
                  <button
                    className="flex w-full items-center gap-2 text-left"
                    onClick={() => setOpenFont(open ? -1 : id)}
                    aria-expanded={open}
                  >
                    <AlertIcon className="size-4 shrink-0 text-attention" />
                    <span className="min-w-0 flex-1 truncate" title={file}>
                      {file}
                    </span>
                    {unitOf(c, result!.items.length) && (
                      <Counter>{unitOf(c, result!.items.length)}</Counter>
                    )}
                  </button>
                  {open && (
                    <div className="mt-1.5 ml-6">
                      <div className="flex flex-wrap gap-1">
                        {result!.items.slice(0, 200).map((g) =>
                          drawable ? (
                            <button
                              key={g}
                              onClick={() => setGlyph({ font: id, name: g })}
                              className={cn(
                                "rounded-md border px-1.5 py-0.5 font-mono text-xs hover:bg-accent",
                                glyph?.font === id &&
                                  glyph.name === g &&
                                  "border-primary bg-selection",
                              )}
                            >
                              {g}
                            </button>
                          ) : (
                            <span
                              key={g}
                              className="rounded-md border px-1.5 py-0.5 font-mono text-xs select-text"
                            >
                              {g}
                            </span>
                          ),
                        )}
                        {result!.items.length > 200 && (
                          <span className="px-1 text-xs text-muted-foreground">
                            and {result!.items.length - 200} more
                          </span>
                        )}
                      </div>
                      {result!.messages.map((m, i) => (
                        <div
                          key={i}
                          className="mt-1 text-xs text-muted-foreground select-text"
                        >
                          {m}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {errors.map(({ id, file, result }) => (
              <div key={id} className="flex gap-2 border-b py-1.5">
                <XCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
                <div className="min-w-0 flex-1 select-text">
                  <div className="truncate">{file}</div>
                  {result!.messages.map((m, i) => (
                    <div
                      key={i}
                      className="text-xs break-words text-destructive"
                    >
                      {m}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {same > 0 && (
              <div className="flex items-center gap-2 border-b py-1.5 text-muted-foreground">
                <CheckCircleIcon className="size-4 shrink-0 text-success" />{" "}
                {plural(same, "font")}: nothing to change
              </div>
            )}
            {na.length > 0 && (
              <div className="flex items-center gap-2 py-1.5 text-muted-foreground">
                <DashIcon className="size-4 shrink-0" />{" "}
                {plural(na.length, "font")}: {na[0].result?.reason}
              </div>
            )}
          </section>
        )}
        <section className="mt-4">
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">
            Same as
          </h3>
          <code className="block font-mono text-xs break-words select-text">
            {command}
          </code>
        </section>
      </div>
    </aside>
  );
}

/** A glyph in a square around its outline: on-curve points as squares, off-curve as circles; new points in attention. */
function GlyphView(props: {
  title: string;
  d: GlyphDrawing | null;
  other: GlyphDrawing | null;
  upm: number;
  after?: boolean;
}) {
  const { d, other } = props;
  if (!d)
    return (
      <figure className="rounded-md border">
        <figcaption className="border-b bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground">
          {props.title}
        </figcaption>
        <div className="grid aspect-square place-items-center text-muted-foreground">
          No glyph
        </div>
      </figure>
    );
  const pts = [...d.pts, ...(other?.pts ?? [])];
  const xs = [0, d.adv, ...pts.map((p) => p[0])];
  const ys = [0, ...pts.map((p) => p[1])];
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys, props.upm * 0.5);
  const size = Math.max(maxX - minX, maxY - minY) * 1.15 || props.upm;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const r = size / 110;
  const known = new Set((other?.pts ?? []).map((p) => `${p[0]},${p[1]}`));
  return (
    <figure className="rounded-md border">
      <figcaption className="border-b bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground">
        {props.title} · {plural(d.pts.length, "point")}
      </figcaption>
      <svg
        viewBox={`${cx - size / 2} ${-(cy + size / 2)} ${size} ${size}`}
        className="block aspect-square w-full"
      >
        <line
          x1={cx - size}
          x2={cx + size}
          y1={0}
          y2={0}
          className="stroke-border"
          strokeWidth={r / 2}
        />
        <line
          x1={0}
          x2={0}
          y1={-(cy + size)}
          y2={-(cy - size)}
          className="stroke-border-muted"
          strokeWidth={r / 2}
        />
        <line
          x1={d.adv}
          x2={d.adv}
          y1={-(cy + size)}
          y2={-(cy - size)}
          className="stroke-border-muted"
          strokeWidth={r / 2}
        />
        <g transform="scale(1,-1)">
          <path
            d={d.d}
            className="fill-neutral-muted stroke-foreground"
            strokeWidth={r / 2.5}
            fillRule="evenodd"
          />
          {d.pts.map(([x, y, on], i) => {
            const fresh = props.after && other && !known.has(`${x},${y}`);
            const cls = fresh
              ? "fill-attention-emphasis stroke-attention-emphasis"
              : "fill-background stroke-primary";
            return on ? (
              <rect
                key={i}
                x={x - r}
                y={y - r}
                width={r * 2}
                height={r * 2}
                className={cls}
                strokeWidth={r / 3}
              />
            ) : (
              <circle
                key={i}
                cx={x}
                cy={y}
                r={r * 0.8}
                className={cls}
                strokeWidth={r / 3}
              />
            );
          })}
        </g>
      </svg>
    </figure>
  );
}

const joinPath = (folder: string, name: string) =>
  folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name;

/** Where the changed fonts go, and what to know first: hinting lost, edits waiting in Fonts. */
function ApplyDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folder: Folder;
  commands: OutlinesCommand[];
  fontIds: number[];
  /** The fonts on which a chosen command was not checked: Apply runs it on them all the same. */
  unchecked: number;
  /** How many fonts are shown. */
  shown: number;
  onCheckFirst: () => void;
  waiting: number;
  onApply: (outputDir: string | null, save: SaveChoices) => void;
  onError: (message: string) => void;
}) {
  const [copies, setCopies] = useState(false);
  const [outputDir, setOutputDir] = useState("");
  const [save, setSave] = useSaveChoices();
  useEffect(() => {
    if (props.open)
      setOutputDir((d) => d || joinPath(props.folder.path, "outlines"));
  }, [props.open, props.folder.path]);
  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder();
      if (picked) setOutputDir(picked);
    } catch (e) {
      props.onError(message(e));
    }
  };
  const ids = new Set(props.fontIds);
  const contours = props.commands.some((c) => c.group === "Contours");
  const hinted = contours
    ? props.folder.fonts.filter((f) => ids.has(f.id) && f.hinting).length
    : 0;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Apply {plural(props.commands.length, "command")} to{" "}
            {plural(props.fontIds.length, "font")}
          </DialogTitle>
          <DialogDescription>
            {props.commands.map((c) => c.title).join(", ")}. In the order of the
            list, each font saved once; Undo puts the fonts written over back as
            they were.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
          {props.fontIds.length === 0 && (
            <div className="flex items-start gap-2 rounded-md border px-3 py-2">
              <CheckCircleIcon className="mt-0.5 size-4 shrink-0 text-success" />
              <span>
                Nothing to change: the check found nothing for these commands in
                the {plural(props.shown, "font")} shown.
              </span>
            </div>
          )}
          {props.unchecked > 0 && (
            <div className="flex items-start gap-2 rounded-md border border-attention-border bg-attention-muted px-3 py-2">
              <AlertIcon className="mt-0.5 size-4 shrink-0 text-attention" />
              <span>
                {props.unchecked === 1
                  ? "1 font was"
                  : `${props.unchecked} fonts were`}{" "}
                not checked with these commands: they run on{" "}
                {props.unchecked === 1 ? "it" : "them"} all the same, and only a
                font they change is saved. Check first to see what changes.
              </span>
            </div>
          )}
          <label className="flex items-center gap-2.5">
            <Radio
              name="target"
              checked={!copies}
              onChange={() => setCopies(false)}
            />
            Overwrite the fonts
          </label>
          <label className="flex items-center gap-2.5">
            <Radio
              name="target"
              checked={copies}
              onChange={() => setCopies(true)}
            />
            Save copies in a folder (the subfolders are kept)
          </label>
          <div className="ml-6.5 flex gap-2">
            <Input
              className="font-mono text-xs"
              value={outputDir}
              disabled={!copies}
              onChange={(e) => setOutputDir(e.target.value)}
            />
            {!isBrowserMode() && (
              <Button disabled={!copies} onClick={browse}>
                Browse…
              </Button>
            )}
          </div>
          {hinted > 0 && (
            <div className="flex items-start gap-2 rounded-md border border-attention-border bg-attention-muted px-3 py-2">
              <AlertIcon className="mt-0.5 size-4 shrink-0 text-attention" />
              <span>
                {hinted === 1
                  ? "1 of these fonts is hinted"
                  : `${hinted} of these fonts are hinted`}
                : the changed glyphs lose their hinting. Hint the fonts again
                afterwards.
              </span>
            </div>
          )}
          {props.waiting > 0 && !copies && (
            <div className="flex items-start gap-2 rounded-md border border-attention-border bg-attention-muted px-3 py-2">
              <AlertIcon className="mt-0.5 size-4 shrink-0 text-attention" />
              <span>
                Fonts has edits waiting for {plural(props.waiting, "font")}: its
                Write puts them on top of these changes.
              </span>
            </div>
          )}
          <SaveChoicesFields
            className="border-t pt-3"
            value={save}
            onChange={setSave}
          />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>{props.fontIds.length ? "Cancel" : "Close"}</Button>
          </DialogClose>
          {props.unchecked > 0 && (
            <Button onClick={props.onCheckFirst}>Check first</Button>
          )}
          {props.fontIds.length > 0 && (
            <Button
              variant="primary"
              disabled={copies && !outputDir.trim()}
              onClick={() =>
                props.onApply(copies ? outputDir.trim() : null, save)
              }
            >
              {props.unchecked > 0 ? "Apply anyway" : "Apply"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
