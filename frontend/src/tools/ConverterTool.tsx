import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertIcon,
  ArrowRightIcon,
  ArrowSwitchIcon,
  CheckCircleIcon,
  DashIcon,
  SearchIcon,
  SidebarCollapseIcon,
  XCircleIcon,
  XIcon,
} from "@primer/octicons-react";
import { Badge, Counter } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogMessage,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  HeaderCell,
  gridColumns,
  headerRowClass,
  useColumnWidths,
} from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Radio } from "@/components/ui/radio";
import { Select } from "@/components/ui/select";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer";
import { JobBar } from "@/components/job-bar";
import { NumberField, limitsText } from "@/components/number-field";
import { FormatMenu, isVariable, kindOf } from "@/components/format-menu";
import { SaveChoicesFields, useSaveChoices } from "@/components/save-options";
import {
  api,
  isBrowserMode,
  type ConvertOption,
  type ConvertPlan,
  type ConvertReport,
  type ConvertState,
  type CollectionFile,
  type FontFile,
  type Folder,
} from "@/lib/api";
import { cn } from "@/lib/utils";

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Where the converted fonts go, and what is done with a name that is taken: remembered. */
type Output = {
  elsewhere: boolean;
  folder: string;
  overwrite: boolean;
  /** The folder is the one proposed, not one chosen: it follows the open folder. */ proposed?: boolean;
};
const OUTPUT_KEY = "fontthings.converter.output";
function readOutput(): Output {
  try {
    return {
      elsewhere: false,
      folder: "",
      overwrite: true,
      ...JSON.parse(localStorage.getItem(OUTPUT_KEY) ?? "{}"),
    };
  } catch {
    return { elsewhere: false, folder: "", overwrite: true };
  }
}

type SortKey =
  | "file"
  | "format"
  | "family"
  | "style"
  | "upm"
  | "glyphs"
  | "becomes";
const COLUMNS: {
  id: SortKey;
  title: string;
  width: number;
  numeric?: boolean;
  tip?: string;
}[] = [
  { id: "file", title: "File", width: 200 },
  { id: "becomes", title: "Becomes", width: 200 },
  { id: "format", title: "Format", width: 76 },
  { id: "family", title: "Family", width: 130 },
  { id: "style", title: "Style", width: 100 },
  {
    id: "upm",
    title: "UPM",
    width: 64,
    numeric: true,
    tip: "Units per em (head.unitsPerEm)",
  },
  {
    id: "glyphs",
    title: "Glyphs",
    width: 72,
    numeric: true,
    tip: "Number of glyphs (maxp.numGlyphs)",
  },
];

const joinPath = (folder: string, name: string) =>
  folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name;

/** The file name of a path, and the path relative to the open folder when it is in it. */
const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;
function relative(path: string, folder: string) {
  const root = folder.replace(/[\\/]+$/, "");
  return path.startsWith(root) && /[\\/]/.test(path.charAt(root.length))
    ? path.slice(root.length + 1).replace(/\\/g, "/")
    : path;
}

/** The conversions of `ftcli converter`, on the fonts of the open folder: each one becomes a new file, the originals stay as they are. */
export function ConverterTool(props: {
  folder: Folder;
  onChanged: () => void;
  onShowLog: () => void;
}) {
  const { folder, onChanged, onShowLog } = props;
  const [state, setState] = useState<ConvertState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [targetId, setTargetId] = useState(
    () => localStorage.getItem("fontthings.converter.target") ?? "otf",
  );
  const [output, setOutputState] = useState<Output>(readOutput);
  const [save, setSave] = useSaveChoices();
  const [plan, setPlan] = useState<Record<string, ConvertPlan>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [focusId, setFocusId] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  // The quick filters of the Format menu, as in Fonts: the kinds of file checked (none = all), variable or static only.
  const [kinds, setKinds] = useState<Set<string>>(new Set());
  const [axes, setAxes] = useState<"variable" | "static" | null>(null);
  // The panel of the options opens and closes as Details in Fonts.
  const [panelOpen, setPanelOpen] = useState(
    () => localStorage.getItem("fontthings.converter.panel-open") !== "0",
  );
  const showPanel = (open: boolean) => {
    setPanelOpen(open);
    localStorage.setItem("fontthings.converter.panel-open", open ? "1" : "0");
  };
  const [onlyConvertible, setOnlyConvertible] = useState(
    () => localStorage.getItem("fontthings.converter.only") === "1",
  );
  const [sortBy, setSortBy] = useState<{ id: SortKey; desc: boolean }>({
    id: "file",
    desc: false,
  });
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(
    null,
  );
  const [confirm, setConfirm] = useState<number[] | null>(null);
  const running = Boolean(state?.job?.running);
  const target =
    state?.targets.find((t) => t.id === targetId) ?? state?.targets[0];
  const outputDir =
    output.elsewhere && output.folder.trim() ? output.folder.trim() : null;

  const setOutput = (patch: Partial<Output>) =>
    setOutputState((o) => {
      const next = { ...o, ...patch };
      localStorage.setItem(OUTPUT_KEY, JSON.stringify(next));
      return next;
    });

  // The folder proposed for another open folder, or none: the one of this folder instead.
  useEffect(() => {
    const own = joinPath(folder.path, "converted");
    if (
      (output.proposed && output.folder !== own) ||
      (output.elsewhere && !output.folder.trim())
    )
      setOutput({ folder: own, proposed: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder.path]);

  const call = useCallback(async (fn: () => Promise<ConvertState>) => {
    try {
      setState(await fn());
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, []);

  useEffect(() => {
    api
      .convertState()
      .then(setState)
      .catch((e) => setError(message(e)));
  }, [folder.path]);

  // What each font becomes: again when the conversion, the output or the fonts change.
  // The fonts and the collections of the folder: a collection is a row as a font is.
  const rows = useMemo(
    () => [...folder.fonts, ...(folder.collections ?? []).map(collectionRow)],
    [folder.fonts, folder.collections],
  );
  const fontsKey = rows.map((f) => f.file).join("\n");
  // The options name the files too (the formats of the web, the names obfuscated).
  const optionsKey = JSON.stringify(state?.options[targetId] ?? null);
  useEffect(() => {
    if (!target || running) return;
    let live = true;
    api
      .convertPlan(target.id, outputDir, output.overwrite)
      .then((p) => live && setPlan(p))
      .catch((e) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [target, outputDir, output.overwrite, fontsKey, optionsKey, running]);

  // While a conversion runs, ask for its progress; when it ends, say how it went.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const s = await api.convertState();
      setState(s);
      if (!s.job?.running) {
        onChanged();
        if (s.report)
          setToast(
            outcome(
              s.report,
              s.targets.find((t) => t.id === s.report!.target)?.title ?? "",
            ),
          );
      }
    }, 250);
    return () => clearInterval(timer);
  }, [running, onChanged]);

  useEffect(() => {
    if (!toast || toast.error) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const convertible = useCallback(
    (id: number) => plan[String(id)]?.status === "ok",
    [plan],
  );
  // A new plan (another target, output or folder): the fonts that can't be converted drop out of the selection.
  useEffect(() => {
    setSelected((sel) => {
      const kept = [...sel].filter(convertible);
      return kept.length === sel.size ? sel : new Set(kept);
    });
  }, [convertible]);
  const widths = useColumnWidths(
    "fontthings.converter.columns",
    Object.fromEntries(COLUMNS.map((c) => [c.id, c.width])),
  );
  const template = {
    gridTemplateColumns: gridColumns([
      40,
      ...COLUMNS.map((c) =>
        c.id === "becomes"
          ? { width: widths.width(c.id), fill: true as const }
          : widths.width(c.id),
      ),
    ]),
  };

  const fonts = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    const text = (f: FontFile, key: SortKey) => {
      if (key !== "becomes") return String(f[key]);
      const p = plan[String(f.id)];
      return p?.status === "ok" ? baseName(p.out_file) : "";
    };
    return rows
      .filter((f) => !onlyConvertible || convertible(f.id))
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
      )
      .sort(
        (a, b) =>
          (sortBy.desc ? -1 : 1) *
            text(a, sortBy.id).localeCompare(text(b, sortBy.id), undefined, {
              numeric: true,
            }) || a.file.localeCompare(b.file),
      );
  }, [rows, filter, onlyConvertible, kinds, axes, convertible, sortBy, plan]);

  const focused = fonts.find((f) => f.id === focusId) ?? fonts[0] ?? null;
  // The fonts converted: the selected ones that can be, or with none selected all those shown that can be.
  // Only the fonts that can be converted to the target can be selected: the others, after a change of target, drop out.
  const selectedIds = [...selected].filter(
    (id) => convertible(id) && rows.some((f) => f.id === id),
  );
  const chosen = (
    selectedIds.length ? selectedIds : fonts.map((f) => f.id)
  ).filter(convertible);
  // The files there already that the conversion replaces: the CSS file of a folder once.
  const taken = [
    ...new Set(
      chosen.flatMap((id) => {
        const p = plan[String(id)];
        return p?.status === "ok" ? p.taken : [];
      }),
    ),
  ];

  const select = (ids: number[], on: boolean) => {
    const next = new Set(selectedIds);
    for (const id of ids.filter(convertible)) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
  };
  // The table and its keys, as in Fonts.
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<number | null>(null);
  const ranged = useRef(false);
  const between = (a: number, b: number) => {
    const [from, to] = [
      fonts.findIndex((f) => f.id === a),
      fonts.findIndex((f) => f.id === b),
    ];
    return from < 0 || to < 0
      ? [b]
      : fonts
          .slice(Math.min(from, to), Math.max(from, to) + 1)
          .map((f) => f.id);
  };
  const move = (step: number, extend = false) => {
    if (!fonts.length) return;
    const at = focused ? fonts.findIndex((f) => f.id === focused.id) : -1;
    const next = fonts[Math.min(fonts.length - 1, Math.max(0, at + step))];
    if (extend) {
      anchor.current ??= focused?.id ?? next.id;
      setSelected(
        new Set(between(anchor.current, next.id).filter(convertible)),
      );
    }
    setFocusId(next.id);
    list.current
      ?.querySelector(`[data-font="${next.id}"]`)
      ?.scrollIntoView({ block: "nearest" });
  };
  const onListKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const at = e.target as HTMLElement;
    if (
      at.tagName === "INPUT" ||
      at.tagName === "TEXTAREA" ||
      at.closest('[role="menu"]')
    )
      return;
    const inList = at === e.currentTarget;
    const done = () => {
      e.preventDefault();
      if (!inList) e.currentTarget.focus();
    };
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      done();
      if (!e.shiftKey) anchor.current = null;
      move(e.key === "ArrowDown" ? 1 : -1, e.shiftKey);
    } else if (e.key === "Home" || e.key === "End") {
      done();
      if (!e.shiftKey) anchor.current = null;
      move(e.key === "Home" ? -fonts.length : fonts.length, e.shiftKey);
    } else if (
      e.key.toLowerCase() === "a" &&
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      !e.shiftKey
    ) {
      done();
      setSelected(new Set(fonts.map((f) => f.id).filter(convertible)));
    } else if (e.key === "Escape" && selected.size) {
      done();
      anchor.current = null;
      setSelected(new Set());
    } else if (inList && focused && e.key === "Enter") {
      done();
      showPanel(true);
    } else if (inList && focused && e.key === " ") {
      done();
      anchor.current = focused.id;
      select([focused.id], !selectedIds.includes(focused.id));
    }
  };

  const run = (ids: number[]) => {
    setConfirm(null);
    if (!target) return;
    call(() =>
      api.convertRun(
        target.id,
        ids,
        outputDir,
        output.overwrite,
        save.reorderTables,
        save.stamp,
      ),
    );
  };
  const start = () =>
    taken.length && output.overwrite ? setConfirm(chosen) : run(chosen);
  const problem = target ? state?.problems[target.id] : null;

  if (!state || !target)
    return (
      <div className="grid h-full place-items-center text-muted-foreground">
        {error ?? "Reading the conversions…"}
      </div>
    );
  const selectable = fonts.filter((f) => convertible(f.id));
  const allShown =
    selectable.length > 0 &&
    selectable.every((f) => selectedIds.includes(f.id));
  const someShown = selectable.some((f) => selectedIds.includes(f.id));
  const convertLabel = `Convert ${plural(chosen.length, "font")} to ${target.title}`;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* The conversion first; then, on the left as in Fonts and Naming, the filters. */}
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <span className="shrink-0 text-muted-foreground">Convert to</span>
        <div className="segmented" role="radiogroup" aria-label="Convert to">
          {state.targets.map((t) => (
            <button
              key={t.id}
              role="radio"
              aria-checked={t.id === target.id}
              data-on={t.id === target.id}
              disabled={running}
              title={t.summary}
              onClick={() => {
                setTargetId(t.id);
                localStorage.setItem("fontthings.converter.target", t.id);
              }}
            >
              <span>
                <span data-text={t.title}>{t.title}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="mx-2 h-5 w-px shrink-0 bg-border" />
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
          fonts={rows}
          kinds={kinds}
          onKinds={setKinds}
          axes={axes}
          onAxes={setAxes}
        />
        <ToggleSwitch
          className="ml-2"
          checked={onlyConvertible}
          onCheckedChange={(v) => {
            setOnlyConvertible(v);
            localStorage.setItem("fontthings.converter.only", v ? "1" : "0");
          }}
        >
          Only convertible
        </ToggleSwitch>
        <div className="flex-1" />
        <Button
          variant={panelOpen ? "selected" : "default"}
          aria-pressed={panelOpen}
          aria-label="Options"
          title="The options of the conversion and the font shown (Enter)"
          onClick={() => showPanel(!panelOpen)}
        >
          <SidebarCollapseIcon className="-scale-x-100" />{" "}
          <span className="max-[1199px]:hidden">Options</span>
        </Button>
      </div>
      {error && (
        <div className="flex items-center gap-2 border-b border-danger-border bg-danger-muted px-4 py-2 text-destructive">
          <span className="flex-1 select-text">{error}</span>
          <Button
            variant="invisible"
            size="sm"
            onClick={() => setError(null)}
            aria-label="Dismiss"
          >
            <XIcon />
          </Button>
        </div>
      )}
      {state.job?.running && (
        <JobBar
          doing="Converting"
          job={state.job}
          stop={{
            title: "Stop the conversion?",
            kept: "The fonts already converted stay.",
            current: "The one being converted is finished first.",
            left: "{n} are not converted.",
            button: "Stop",
          }}
          onPause={(paused) => call(() => api.convertPause(paused))}
          onStop={() => call(api.convertCancel)}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <div
          ref={list}
          tabIndex={0}
          onKeyDown={onListKey}
          className="group/list min-w-0 flex-1 overflow-auto outline-none"
          role="grid"
          aria-label="Fonts"
        >
          <div className="sticky top-0 z-10 grid" style={template}>
            <div
              className={cn(headerRowClass, "col-span-full grid")}
              style={template}
            >
              <div className="grid place-items-center">
                <Checkbox
                  checked={
                    allShown ? true : someShown ? "indeterminate" : false
                  }
                  disabled={!selectable.length}
                  onCheckedChange={() =>
                    select(
                      selectable.map((f) => f.id),
                      !allShown,
                    )
                  }
                  aria-label="Select all fonts shown"
                />
              </div>
              {selectedIds.length ? (
                // The commands of the selection take the place of the column titles.
                <div className="col-span-full col-start-2 flex min-w-0 items-center gap-1 px-3 text-foreground">
                  <span className="font-semibold whitespace-nowrap">
                    {selectedIds.length} selected
                  </span>
                  <Button
                    variant="invisible"
                    size="sm"
                    className="mr-1 shrink-0 px-1.5 text-muted-foreground"
                    title="Clear selection"
                    aria-label="Clear selection"
                    onClick={() => setSelected(new Set())}
                  >
                    <XIcon />
                  </Button>
                  <Button
                    variant="invisible"
                    className="shrink-0"
                    disabled={running || !chosen.length || Boolean(problem)}
                    onClick={start}
                  >
                    <ArrowSwitchIcon /> {convertLabel}
                  </Button>
                </div>
              ) : (
                COLUMNS.map((c, i) => (
                  <HeaderCell
                    key={c.id}
                    align={c.numeric ? "end" : undefined}
                    title={c.tip}
                    line={i === COLUMNS.length - 1 ? "none" : "right"}
                    sorted={
                      sortBy.id === c.id && (sortBy.desc ? "desc" : "asc")
                    }
                    onSort={() =>
                      setSortBy((s) => ({
                        id: c.id,
                        desc: s.id === c.id ? !s.desc : false,
                      }))
                    }
                    resize={
                      i === COLUMNS.length - 1 ? undefined : widths.resize(c.id)
                    }
                  >
                    {c.title}
                  </HeaderCell>
                ))
              )}
            </div>
          </div>
          {fonts.length === 0 && (
            <div className="px-4 py-6 text-muted-foreground">
              {rows.length ? "No font shown." : "The folder has no fonts."}{" "}
              {rows.length > 0 && (
                <button
                  className="text-primary hover:underline"
                  onClick={() => {
                    setFilter("");
                    setKinds(new Set());
                    setAxes(null);
                    setOnlyConvertible(false);
                    localStorage.setItem("fontthings.converter.only", "0");
                  }}
                >
                  Show every font
                </button>
              )}
            </div>
          )}
          {fonts.map((f) => {
            const p = plan[String(f.id)];
            const isSel = selectedIds.includes(f.id);
            const ok = p?.status === "ok";
            return (
              <div
                key={f.id}
                data-font={f.id}
                onMouseDown={(e) => e.shiftKey && e.preventDefault()}
                onClick={(e) => {
                  setFocusId(f.id);
                  if (
                    (e.target as HTMLElement).closest(
                      "button,input,[role=checkbox]",
                    )
                  )
                    return;
                  if (e.shiftKey && anchor.current !== null)
                    select(between(anchor.current, f.id), true);
                  else if (e.ctrlKey || e.metaKey || e.shiftKey) {
                    select([f.id], !selectedIds.includes(f.id));
                    anchor.current = f.id;
                  }
                }}
                className={cn(
                  "group relative grid h-9 items-center border-b hover:bg-accent",
                  isSel && "bg-selection hover:bg-selection",
                  focused?.id === f.id &&
                    "before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary",
                  focused?.id === f.id &&
                    "after:pointer-events-none after:absolute after:inset-0 group-focus-visible/list:after:outline-2 group-focus-visible/list:after:-outline-offset-2 group-focus-visible/list:after:outline-ring group-focus-visible/list:after:outline-solid",
                )}
                style={template}
              >
                <div
                  className="grid h-full place-items-center"
                  onClickCapture={(e) => {
                    ranged.current = e.shiftKey;
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Checkbox
                    checked={isSel}
                    disabled={!ok}
                    title={
                      !ok && p?.status === "n/a"
                        ? `${p.reason}: it can't be converted to ${target.title}`
                        : undefined
                    }
                    onCheckedChange={(v) => {
                      select(
                        ranged.current && anchor.current !== null
                          ? between(anchor.current, f.id)
                          : [f.id],
                        v === true,
                      );
                      if (!ranged.current || anchor.current === null)
                        anchor.current = f.id;
                      ranged.current = false;
                    }}
                    aria-label="Select this font"
                  />
                </div>
                <span
                  className={cn(
                    "truncate px-3",
                    !ok && "text-muted-foreground",
                  )}
                  title={f.file}
                >
                  {f.file}
                </span>
                <span className="flex min-w-0 items-center gap-1.5 px-3">
                  {!p ? null : p.status === "ok" ? (
                    <>
                      <span className="truncate" title={p.out_files.join("\n")}>
                        {f.id < 0
                          ? plural(p.out_files.length, "file")
                          : relative(p.out_file, folder.path)}
                      </span>
                      {p.out_files.length > 1 && f.id >= 0 && (
                        <Counter
                          title={p.out_files
                            .map((f) => relative(f, folder.path))
                            .join("\n")}
                          aria-label={`${p.out_files.length - 1} more`}
                        >
                          +{p.out_files.length - 1}
                        </Counter>
                      )}
                      {p.exists && (
                        <span
                          className="grid shrink-0 place-items-center text-attention"
                          role="img"
                          aria-label="Replaces a file"
                          title={
                            p.out_files.length > 1
                              ? "Some files with these names are there already: the conversion replaces them"
                              : "A file with this name is there already: the conversion replaces it"
                          }
                        >
                          <AlertIcon />
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="truncate text-muted-foreground">
                      {p.reason}
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    "truncate px-3",
                    !ok && "text-muted-foreground",
                  )}
                >
                  {f.format}
                </span>
                <span
                  className={cn(
                    "truncate px-3",
                    !ok && "text-muted-foreground",
                  )}
                >
                  {f.family}
                </span>
                <span
                  className={cn(
                    "truncate px-3",
                    !ok && "text-muted-foreground",
                  )}
                >
                  {f.style}
                </span>
                <span
                  className={cn(
                    "truncate px-3 text-right tabular-nums",
                    !ok && "text-muted-foreground",
                  )}
                >
                  {f.upm}
                </span>
                <span
                  className={cn(
                    "truncate px-3 text-right tabular-nums",
                    !ok && "text-muted-foreground",
                  )}
                >
                  {f.glyphs}
                </span>
              </div>
            );
          })}
        </div>
        {panelOpen && (
          <ConverterPanel
            state={state}
            targetId={target.id}
            font={focused}
            plan={focused ? plan[String(focused.id)] : undefined}
            folder={folder}
            output={output}
            setOutput={setOutput}
            save={save}
            setSave={setSave}
            running={running}
            onOption={(name, value) =>
              call(() => api.convertSetOption(target.id, name, value))
            }
            onReset={() => call(() => api.convertResetOptions(target.id))}
            onError={setError}
          />
        )}
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">
          {plural(chosen.length, "font")}{" "}
          {selectedIds.length ? "selected" : "shown"} can be converted to{" "}
          {target.title}
          {outputDir ? ` · into ${outputDir}` : " · next to the originals"}
        </span>
        <div className="flex-1" />
        <Button
          variant="primary"
          disabled={
            running ||
            !chosen.length ||
            Boolean(problem) ||
            (output.elsewhere && !outputDir)
          }
          onClick={start}
        >
          <ArrowSwitchIcon /> {convertLabel}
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

      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Replace {plural(taken.length, "file")}?</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogMessage>
              {taken.length === 1
                ? "A file that the conversion writes is there already"
                : `${taken.length} files that the conversion writes are there already`}
              : {taken.slice(0, 3).map(baseName).join(", ")}
              {taken.length > 3 ? "…" : ""}. They are replaced by the converted
              fonts. To keep them, choose “Add a number to the name” in Output.
            </DialogMessage>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button variant="danger" onClick={() => confirm && run(confirm)}>
              Replace and convert
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** A collection as a row of the table: its fonts are counted where a font has its style. */
function collectionRow(c: CollectionFile): FontFile {
  return {
    id: c.id,
    file: c.file,
    outlines: c.format === "OTC" ? "PostScript" : "TrueType",
    flavor: "",
    variable: false,
    format: c.format,
    family: c.family,
    style: plural(c.count, "font"),
    weight: 0,
    width: 0,
    version: "",
    glyphs: c.glyphs,
    upm: c.upm,
    hinting: "",
  };
}

/** How a conversion went, for the message of 5 s (an error stays until closed). */
function outcome(
  report: ConvertReport,
  title: string,
): { text: string; error: boolean } {
  const parts = [
    `${report.converted} of ${plural(report.total, "font")} converted to ${title}`,
  ];
  if (report.cancelled) parts.push("stopped");
  if (report.failed) parts.push(`${report.failed} failed`);
  return { text: parts.join(" · "), error: report.failed > 0 };
}

/** The font clicked, the options of the conversion and where the new fonts go. */
function ConverterPanel(props: {
  state: ConvertState;
  targetId: string;
  font: FontFile | null;
  plan: ConvertPlan | undefined;
  folder: Folder;
  output: Output;
  setOutput: (patch: Partial<Output>) => void;
  save: ReturnType<typeof useSaveChoices>[0];
  setSave: ReturnType<typeof useSaveChoices>[1];
  running: boolean;
  onOption: (name: string, value: unknown) => void;
  onReset: () => void;
  onError: (message: string) => void;
}) {
  const { state, font, plan, output } = props;
  const [width, setWidth] = usePanelWidth("fontthings.converter.panel");
  const target = state.targets.find((t) => t.id === props.targetId)!;
  const options = state.options[target.id] ?? {};
  const flags = state.flags[target.id] ?? [];
  const counts = (o: ConvertOption) =>
    Object.entries(o.only).every(([k, values]) => values.includes(options[k]));
  const result = font
    ? state.report?.fonts.find(
        (r) => r.id === font.id && state.report?.target === target.id,
      )
    : undefined;
  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder();
      if (picked)
        props.setOutput({ folder: picked, elsewhere: true, proposed: false });
    } catch (e) {
      props.onError(message(e));
    }
  };
  const command = [
    state.commands[target.id] ?? target.command,
    ...flags,
    output.overwrite ? "" : "--no-overwrite",
    output.elsewhere && output.folder ? `-out "${output.folder}"` : "",
    props.save.stamp ? "-rts" : "",
    "FOLDER",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <aside
      className="relative max-w-[50%] shrink-0 border-l"
      style={{ width }}
      aria-label="Conversion"
    >
      <PanelResizer width={width} onResize={setWidth} />
      <div className="h-full overflow-y-auto px-5 py-4">
        {font && (
          <section className="mb-4 border-b pb-4">
            <h2
              className="truncate text-base font-semibold select-text"
              title={font.file}
            >
              {font.file}
            </h2>
            <p className="mt-1 text-muted-foreground">
              {font.format} · {font.family} {font.style}
            </p>
            {plan?.status === "ok" ? (
              <>
                {plan.out_files.map((f) => (
                  <p
                    key={f}
                    className="mt-2 flex items-start gap-1.5 select-text"
                  >
                    <ArrowRightIcon className="mt-0.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 break-all">
                      {relative(f, props.folder.path)}
                    </span>
                  </p>
                ))}
                {plan.css_file && (
                  <p
                    className="mt-2 flex items-start gap-1.5 text-muted-foreground select-text"
                    title="With CSS file: written once for all the web fonts of the folder"
                  >
                    <ArrowRightIcon className="mt-0.5 shrink-0" />
                    <span className="min-w-0 break-all">
                      {relative(plan.css_file, props.folder.path)}, with the
                      other fonts of its folder
                    </span>
                  </p>
                )}
              </>
            ) : (
              plan && (
                <p className="mt-2 flex items-center gap-1.5 text-muted-foreground">
                  <DashIcon className="shrink-0" /> {plan.reason}: not converted
                  to {target.title}.
                </p>
              )
            )}
            {result && (
              <div className="mt-2 flex gap-2">
                {result.status === "converted" ? (
                  <CheckCircleIcon className="mt-0.5 shrink-0 text-success" />
                ) : (
                  <XCircleIcon className="mt-0.5 shrink-0 text-destructive" />
                )}
                <div className="min-w-0 flex-1 text-xs select-text">
                  <div
                    className={
                      result.status === "failed" ? "text-destructive" : ""
                    }
                  >
                    {result.status === "converted"
                      ? "Converted"
                      : "Not converted"}
                  </div>
                  {result.messages.map((m, i) => (
                    <div
                      key={i}
                      className={cn(
                        "break-words",
                        result.status === "failed" &&
                          i === result.messages.length - 1
                          ? "text-destructive"
                          : "text-muted-foreground",
                      )}
                    >
                      {m}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        <section>
          <div className="mb-2 flex items-center">
            <h3 className="flex-1 text-xs font-semibold text-muted-foreground">
              Options of {target.title}
            </h3>
            <Button
              variant="invisible"
              size="sm"
              disabled={props.running || !flags.length}
              onClick={props.onReset}
              title="The options of ftcli"
            >
              Reset
            </Button>
          </div>
          <p className="mb-3 text-xs text-muted-foreground">{target.summary}</p>
          <div className="grid gap-3">
            {target.options.length === 0 && (
              <span className="text-xs text-muted-foreground">
                None: the fonts stay as they are, only no longer compressed.
              </span>
            )}
            {target.options.map((o) => (
              <OptionField
                key={o.name}
                option={o}
                value={options[o.name]}
                disabled={props.running || !counts(o)}
                why={counts(o) ? null : needs(o, target.options, options)}
                note={note(o, target.options, options, font)}
                onChange={(v) => props.onOption(o.name, v)}
              />
            ))}
            {state.problems[target.id] && (
              <span className="text-xs text-destructive">
                {state.problems[target.id]}
              </span>
            )}
          </div>
        </section>

        <section className="mt-5 border-t pt-4">
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">
            Output
          </h3>
          <div className="grid gap-2.5">
            <label
              className={cn(
                "flex items-center gap-2.5",
                props.running && "text-muted-foreground",
              )}
            >
              <Radio
                name="converter-where"
                checked={!output.elsewhere}
                disabled={props.running}
                onChange={() => props.setOutput({ elsewhere: false })}
              />
              Next to the original fonts
            </label>
            <label
              className={cn(
                "flex items-center gap-2.5",
                props.running && "text-muted-foreground",
              )}
            >
              <Radio
                name="converter-where"
                checked={output.elsewhere}
                disabled={props.running}
                // A folder is proposed at once, as Fix does with "fixed": Convert never waits for one.
                onChange={() =>
                  props.setOutput(
                    output.folder.trim()
                      ? { elsewhere: true }
                      : {
                          elsewhere: true,
                          folder: joinPath(props.folder.path, "converted"),
                          proposed: true,
                        },
                  )
                }
              />
              In a folder (the subfolders are kept)
            </label>
            <div className="ml-6.5 flex gap-2">
              <Input
                className="min-w-0 font-mono text-xs"
                value={output.folder}
                placeholder="Folder"
                disabled={!output.elsewhere || props.running}
                onChange={(e) =>
                  props.setOutput({ folder: e.target.value, proposed: false })
                }
              />
              {!isBrowserMode() && (
                <Button disabled={props.running} onClick={browse}>
                  Browse…
                </Button>
              )}
            </div>
            {output.elsewhere && !output.folder.trim() && (
              <span className="ml-6.5 text-xs text-destructive">
                Choose a folder to convert into
              </span>
            )}
            <div className="mt-1 text-xs font-semibold text-muted-foreground">
              When a file with the same name is there
            </div>
            <label
              className={cn(
                "flex items-center gap-2.5",
                props.running && "text-muted-foreground",
              )}
            >
              <Radio
                name="converter-taken"
                checked={output.overwrite}
                disabled={props.running}
                onChange={() => props.setOutput({ overwrite: true })}
              />
              Replace it
            </label>
            <label
              className={cn(
                "flex items-center gap-2.5",
                props.running && "text-muted-foreground",
              )}
            >
              <Radio
                name="converter-taken"
                checked={!output.overwrite}
                disabled={props.running}
                onChange={() => props.setOutput({ overwrite: false })}
              />
              Add a number to the name
            </label>
            <SaveChoicesFields
              className="mt-1 border-t pt-3"
              value={props.save}
              disabled={props.running}
              onChange={props.setSave}
            />
          </div>
        </section>

        <section className="mt-5 border-t pt-4">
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

/** Why an option doesn't count with the others as they are: "Needs Correct contours", "Only with qu2cu (fontTools)". */
function needs(
  o: ConvertOption,
  all: ConvertOption[],
  options: Record<string, unknown>,
) {
  const [name, values] =
    Object.entries(o.only).find(
      ([k, values]) => !values.includes(options[k]),
    ) ?? [];
  const other = all.find((x) => x.name === name);
  if (!other || !values) return null;
  if (other.type === "bool")
    return values[0] === true
      ? `Needs ${other.label}`
      : `Only without ${other.label}`;
  return `Only with ${values.map((v) => other.choices[String(v)] ?? String(v)).join(" or ")}`;
}

/** A number of units, as short as it can be said ("1", "2.05"). */
function units(n: number) {
  const text = String(Math.round(n * 100) / 100);
  return `${text} ${text === "1" ? "unit" : "units"}`;
}

/** What a number means in the font shown: a tolerance in its units, how far Simplify can move a curve. */
function note(
  o: ConvertOption,
  all: ConvertOption[],
  options: Record<string, unknown>,
  font: FontFile | null,
) {
  const upm = (options.target_upm as number | null | undefined) ?? font?.upm;
  const scaled = options.target_upm != null;
  const at = scaled ? `at ${upm} UPM` : `in this font (${upm} UPM)`;
  if (o.per_em) {
    const value = options[o.name] as number;
    return upm ? `= ${units((value / 1000) * upm)} ${at}` : null;
  }
  if (o.multiple_of) {
    const level = options[o.name] as number;
    const base = all.find((x) => x.name === o.multiple_of);
    if (!base || !level) return level === 0 ? "Doesn't merge" : null;
    const tolerance = options[base.name] as number;
    const times = `${level} × ${base.label.toLowerCase()}`;
    return upm
      ? `Merges may move curves up to ${units(((level * tolerance) / 1000) * upm)} ${at} (${times})`
      : `Merges may move curves up to ${times}`;
  }
  return null;
}

/** One option: a check box, a menu of choices, a segmented control or a number (an optional one can be empty). */
function OptionField(props: {
  option: ConvertOption;
  value: unknown;
  disabled: boolean;
  why: string | null;
  note: string | null;
  onChange: (value: unknown) => void;
}) {
  const { option: o } = props;
  const why = props.why && (
    <span className="block text-xs text-muted-foreground">{props.why}</span>
  );
  if (o.type === "bool")
    return (
      <label className="flex items-start gap-2.5" title={o.flag}>
        <Checkbox
          className="mt-0.5"
          checked={props.value === true}
          disabled={props.disabled}
          onCheckedChange={(v) => props.onChange(v === true)}
        />
        <span className="min-w-0">
          <span className={cn(props.disabled && "text-muted-foreground")}>
            {o.label}
          </span>
          {why}
          <span className="block text-xs text-muted-foreground">{o.help}</span>
          {o.attention && props.value === true && (
            <span className="mt-1 flex gap-1.5 text-xs text-attention">
              <AlertIcon className="mt-px size-3 shrink-0" /> {o.attention}
            </span>
          )}
        </span>
      </label>
    );
  const title = (
    <span
      className={cn(
        "flex items-center gap-2 font-semibold",
        props.disabled && "text-muted-foreground",
      )}
    >
      {o.label}
      {o.experimental && <Badge variant="attention">Experimental</Badge>}
      {o.type !== "choice" && !o.segmented && (
        <span className="text-xs font-normal text-muted-foreground">
          {limitsText(o)}
        </span>
      )}
    </span>
  );
  const extra = (
    <>
      {why}
      {o.segmented && props.note && !props.why && (
        <span className="text-xs text-muted-foreground">{props.note}</span>
      )}
      <span className="text-xs text-muted-foreground">{o.help}</span>
    </>
  );
  if (o.segmented) {
    // A few whole numbers, or the choices of a "choice".
    const values: (number | string)[] =
      o.type === "choice"
        ? Object.keys(o.choices)
        : Array.from(
            { length: (o.max ?? 0) - (o.min ?? 0) + 1 },
            (_, i) => (o.min ?? 0) + i,
          );
    return (
      <div className="grid gap-1" title={o.flag}>
        {title}
        <div className="segmented w-fit" role="radiogroup" aria-label={o.label}>
          {values.map((v) => {
            const label =
              o.type === "choice"
                ? o.choices[String(v)]
                : (o.labels[String(v)] ?? String(v));
            return (
              <button
                key={v}
                role="radio"
                aria-checked={props.value === v}
                data-on={props.value === v}
                disabled={props.disabled}
                onClick={() => props.value !== v && props.onChange(v)}
              >
                <span>
                  <span data-text={label}>{label}</span>
                </span>
              </button>
            );
          })}
        </div>
        {extra}
      </div>
    );
  }
  return (
    <label className="grid gap-1" title={o.flag}>
      {title}
      {o.type === "choice" ? (
        <Select
          value={String(props.value)}
          disabled={props.disabled}
          onChange={(e) => props.onChange(e.target.value)}
        >
          {Object.entries(o.choices).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      ) : (
        <OptionNumber
          option={o}
          value={props.value as number | null}
          disabled={props.disabled}
          note={props.why ? null : props.note}
          onChange={props.onChange}
        />
      )}
      {extra}
    </label>
  );
}

/** A number of the options (NumberField, which says when it is out of the usual values). */
function OptionNumber(props: {
  option: ConvertOption;
  value: number | null;
  disabled: boolean;
  note: string | null;
  onChange: (value: unknown) => void;
}) {
  const { option: o } = props;
  return (
    <NumberField
      limits={{
        kind: o.type === "int" ? "int" : "float",
        min: o.min,
        max: o.max,
        empty: o.optional ? "as the font" : undefined,
      }}
      value={props.value}
      disabled={props.disabled}
      steps={o.steps}
      increment={o.increment}
      placeholder={o.optional ? "As the font" : undefined}
      className="w-28"
      onChange={props.onChange}
    >
      {props.note && (
        <span className="text-xs text-muted-foreground">{props.note}</span>
      )}
    </NumberField>
  );
}
