import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  PlusIcon,
  SearchIcon,
  SidebarCollapseIcon,
  SquareCircleIcon,
  SyncIcon,
  ToolsIcon,
  TrashIcon,
  UndoIcon,
  XIcon,
} from "@primer/octicons-react";
import { Replace } from "lucide-react"; // Octicons have no replace icon
import { Button } from "@/components/ui/button";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { UnderlineNav, UnderlineNavItem } from "@/components/ui/underline-nav";
import {
  gridColumns,
  HeaderCell,
  headerRowClass,
  useColumnWidths,
} from "@/components/ui/data-table";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Radio } from "@/components/ui/radio";
import {
  api,
  isBrowserMode,
  type Folder,
  type InfoColumn,
  type InfoGroup,
  type InfoOp,
  type InfoRow,
  type InfoState,
  type InfoValue,
  type NameRecord,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { NamesView } from "./info/NamesView";
import { OpDialog } from "./info/OpDialog";
import { BitsPanel } from "./info/BitsPanel";

const stored = (key: string) => localStorage.getItem(`fontthings.info.${key}`);
const store = (key: string, value: string) =>
  localStorage.setItem(`fontthings.info.${key}`, value);
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;
const joinPath = (folder: string, name: string) =>
  folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Numbers are right-aligned: the integers, the decimals, and the menus of numbers (the OS/2 version). */
const numeric = (c: InfoColumn) =>
  c.kind === "int" ||
  c.kind === "float" ||
  (c.kind === "choice" && c.choices.every(([, label]) => /^\d+$/.test(label)));

/**
 * Font info: the values of the font tables, one row per font. An edit waits until Write; the
 * table shows each value now and after writing, computed on a copy of the font.
 */
export function InfoTool(props: {
  folder: Folder;
  /** Where the tabs of the tables go: the header of the window. */
  nav: HTMLElement | null;
  /** Fonts were written: the folder and the log changed. */
  onChanged: () => void;
  onShowLog: () => void;
}) {
  const { folder, onChanged, onShowLog } = props;
  const [tab, setTab] = useState(() => stored("tab") ?? "OS/2");
  useEffect(() => {
    store("tab", tab);
  }, [tab]);
  const [state, setState] = useState<InfoState | null>(null);
  const [filter, setFilter] = useState("");
  const [grouped, setGrouped] = useState(() => stored("grouped") !== "0");
  useEffect(() => {
    store("grouped", grouped ? "1" : "0");
  }, [grouped]);
  // The groups of columns hidden in each tab.
  const [hidden, setHidden] = useState<Set<string>>(
    () => new Set((stored(`hidden.${tab}`) ?? "").split(",").filter(Boolean)),
  );
  useEffect(() => {
    setHidden(
      new Set((stored(`hidden.${tab}`) ?? "").split(",").filter(Boolean)),
    );
  }, [tab]);
  const toggleGroup = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    store(`hidden.${tab}`, [...next].join(","));
    setHidden(next);
  };
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const anchor = useRef<number | null>(null);
  const [editing, setEditing] = useState<{ id: number; key: string } | null>(
    null,
  );
  const [writeOpen, setWriteOpen] = useState(false);
  /** A recalculation or a name command with options waits for them in a dialog. */
  const [asking, setAsking] = useState<InfoOp | null>(null);
  // The name tab: the font whose records are shown.
  const [focus, setFocus] = useState<number | null>(null);
  const focusOf = useRef<{ tab: string; focus: number | null }>({ tab, focus });
  focusOf.current = { tab, focus };
  /** The state of the tab, with the records of the font in focus in the name tab. */
  const fetchState = useCallback(() => {
    const { tab: t, focus: f } = focusOf.current;
    return api.infoState(t, t === "name" ? f : null);
  }, []);
  // The Bits panel of the OS/2 and head tabs: the bits of the font clicked last.
  const [bitsOpen, setBitsOpen] = useState(() => stored("bits") !== "0");
  useEffect(() => {
    store("bits", bitsOpen ? "1" : "0");
  }, [bitsOpen]);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(
    null,
  );
  useEffect(() => {
    if (!toast || toast.error) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const call = useCallback(
    async (action: () => Promise<InfoState>) => {
      try {
        const s = await action();
        // The actions answer without the records of the name tab: ask for them.
        setState(
          s.tab === "name" && focusOf.current.focus !== null
            ? await fetchState()
            : s,
        );
      } catch (e) {
        setToast({ text: message(e), error: true });
      }
    },
    [fetchState],
  );

  // The values of the tab, read again when the fonts of the folder change.
  useEffect(() => {
    call(fetchState);
  }, [call, fetchState, tab, focus, folder.path, folder.fonts]);
  useEffect(() => {
    setSelected(new Set());
    setFocus(null);
  }, [folder.path]);

  // While a recalculation or a write runs, ask how far it is; when a write ends, say how it went.
  const running = Boolean(state?.job?.running);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      try {
        const s = await fetchState();
        setState(s);
        if (s.job?.running) return;
        onChanged();
        if (s.job?.kind === "write" && s.report) {
          const r = s.report;
          const parts = [
            `${r.saved} saved`,
            `${r.unchanged} unchanged`,
            r.failed ? `${r.failed} failed` : "",
            r.cancelled ? "stopped" : "",
          ].filter(Boolean);
          setToast({
            text: `${r.failed ? "Written, with errors" : "Done"}: ${parts.join(" · ")}${r.failed ? " · see the log" : ""}`,
            error: r.failed > 0,
          });
          if (r.failed) onShowLog();
        }
      } catch (e) {
        setToast({ text: message(e), error: true });
      }
    }, 250);
    return () => clearInterval(timer);
  }, [running, fetchState, onChanged, onShowLog]);

  const columns = useMemo(() => state?.columns ?? [], [state]);
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const all = (state?.rows ?? []).filter(
      (r) =>
        !q ||
        r.file.toLowerCase().includes(q) ||
        r.family.toLowerCase().includes(q),
    );
    return grouped
      ? [...all].sort(
          (a, b) =>
            a.family.localeCompare(b.family) || a.file.localeCompare(b.file),
        )
      : all;
  }, [state, filter, grouped]);

  // The name tab shows the records of one font: the first one until another is clicked.
  useEffect(() => {
    if (
      tab === "name" &&
      rows.length &&
      (focus === null || !rows.some((r) => r.id === focus))
    )
      setFocus(rows[0].id);
  }, [tab, rows, focus]);

  const nav =
    props.nav &&
    state &&
    createPortal(
      <UnderlineNav className="ml-1" aria-label="Font info tables">
        {state.tabs.map((t) => (
          <UnderlineNavItem
            key={t.id}
            current={tab === t.id}
            onClick={() => {
              setEditing(null);
              setTab(t.id);
            }}
          >
            {t.id}
          </UnderlineNavItem>
        ))}
      </UnderlineNav>,
      props.nav,
    );

  if (!state)
    return (
      <div className="grid h-full place-items-center text-muted-foreground">
        Reading the fonts…
      </div>
    );

  const current = state.tabs.find((t) => t.id === tab);
  if (!current?.built)
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        {nav}
        <div>
          <h1 className="text-xl font-semibold">{tab}</h1>
          <p className="mt-2">
            This table is not built yet: it comes in one of the next versions.
          </p>
          {current?.command && (
            <p className="mt-3 text-xs text-muted-foreground">
              Same as{" "}
              <code className="rounded-sm border bg-muted px-1.5 py-0.5 font-mono">
                {current.command}
              </code>
            </p>
          )}
        </div>
      </div>
    );

  // An edit goes to the selected fonts when the font is one of them, else to the font alone.
  const targets = (id: number) => (selected.has(id) ? [...selected] : [id]);
  const edit = (row: InfoRow, column: InfoColumn, value: InfoValue) => {
    setEditing(null);
    call(() => api.infoEdit(tab, targets(row.id), column.key, value));
  };
  const ids = [...selected];
  const isRecalc = (op: string) => state.recalcs.some((x) => x.id === op);
  /** Run a recalculation or a command; one with options asks for them first. */
  const runOp = (op: InfoOp) => {
    if (op.params.length) setAsking(op);
    else
      call(() =>
        isRecalc(op.id)
          ? api.infoRecalc(tab, ids, op.id)
          : api.infoCommand(tab, ids, op.id, op.preset ?? {}),
      );
  };
  const names = tab === "name";
  // A whole bit field changes with its bits: count the bits only.
  const valueColumns = columns.filter((c) => c.kind !== "bits");
  const hasBits = tab === "OS/2" || tab === "head";
  const bitsRow = rows.find((r) => r.id === focus) ?? rows[0] ?? null;
  const changedCells = names
    ? state.rows.reduce((n, r) => n + (r.changes ?? 0), 0)
    : state.rows.reduce(
        (n, r) =>
          n +
          (r.after
            ? valueColumns.filter((c) => r.after![c.key] !== r.values[c.key])
                .length
            : 0),
        0,
      );
  const changedFonts = names
    ? state.rows.filter((r) => r.changes).length
    : state.rows.filter(
        (r) =>
          r.after &&
          valueColumns.some((c) => r.after![c.key] !== r.values[c.key]),
      ).length;
  // An edit of a record goes to the checked fonts when the font in focus is one of them.
  const setRecord = (record: NameRecord, value: string) => {
    if (focus === null || !record.set) return;
    call(() =>
      api.infoCommand(tab, targets(focus), "name.set-name", {
        ...record.set,
        name_string: value,
      }),
    );
  };
  const deleteRecord = (record: NameRecord) => {
    if (focus === null || !record.remove) return;
    call(() =>
      api.infoCommand(tab, targets(focus), "name.del-names", record.remove!),
    );
  };
  const scope = ids.length
    ? `For the ${plural(ids.length, names ? "checked font" : "selected font")}.`
    : "For all the fonts.";

  const toggle = (id: number, shift: boolean) => {
    const next = new Set(selected);
    if (shift && anchor.current !== null) {
      const a = rows.findIndex((r) => r.id === anchor.current);
      const b = rows.findIndex((r) => r.id === id);
      const on = !selected.has(id);
      for (const r of rows.slice(Math.min(a, b), Math.max(a, b) + 1)) {
        if (on) next.add(r.id);
        else next.delete(r.id);
      }
    } else if (next.has(id)) next.delete(id);
    else next.add(id);
    anchor.current = id;
    setSelected(next);
  };
  const setMany = (list: number[], on: boolean) => {
    const next = new Set(selected);
    for (const id of list) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {nav}
      {names && state.menus ? (
        <NamesToolbar
          menus={state.menus}
          filter={filter}
          setFilter={setFilter}
          count={ids.length}
          running={running}
          undo={state.undo}
          pending={state.pending}
          onRun={runOp}
          onUndo={() => call(() => api.infoUndo(tab))}
          onReset={() =>
            call(() => api.infoReset(tab, ids.length ? ids : null))
          }
        />
      ) : (
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <div className="relative w-48 min-w-28 shrink">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter by file or family"
              className="pl-8"
            />
          </div>
          <ToggleSwitch
            className="ml-2"
            checked={grouped}
            onCheckedChange={setGrouped}
          >
            Group by family
          </ToggleSwitch>
          {state.groups.length > 1 && (
            <div className="ml-2 flex shrink-0 items-center gap-2">
              <span className="text-muted-foreground">Show</span>
              <div
                className="segmented"
                role="group"
                aria-label="Groups of columns"
              >
                {state.groups.map((g) => {
                  const on = !hidden.has(g.id);
                  return (
                    <button
                      key={g.id}
                      aria-pressed={on}
                      data-on={on}
                      onClick={() => toggleGroup(g.id)}
                      title={`${on ? "Hide" : "Show"} ${g.title}`}
                    >
                      <span>
                        <span data-text={g.button}>{g.button}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex-1" />
          {state.menus && (
            <CommandButtons
              menus={state.menus}
              count={ids.length}
              running={running}
              undo={state.undo}
              onRun={runOp}
              onUndo={() => call(() => api.infoUndo(tab))}
            />
          )}
          {state.recalcs.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button disabled={running}>
                  <SyncIcon /> Recalculate{" "}
                  <ChevronDownIcon className="text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>
                  {ids.length
                    ? `For the ${plural(ids.length, "selected font")}`
                    : "For all the fonts"}
                </DropdownMenuLabel>
                {state.recalcs.map((r) => (
                  <DropdownMenuItem key={r.id} onSelect={() => runOp(r)}>
                    {r.title}
                    {r.params.length > 0 && "…"}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            disabled={running || !state.pending}
            onClick={() =>
              call(() => api.infoReset(tab, ids.length ? ids : null))
            }
            title={
              ids.length
                ? "Drop the edits of the selected fonts"
                : "Drop all the edits"
            }
          >
            <UndoIcon /> Reset
          </Button>
          {hasBits && (
            <Button
              variant={bitsOpen ? "selected" : "default"}
              aria-pressed={bitsOpen}
              onClick={() => setBitsOpen(!bitsOpen)}
              title="Show or hide the bits of the font clicked last"
            >
              <SidebarCollapseIcon className="-scale-x-100" /> Bits
            </Button>
          )}
        </div>
      )}
      {state.job?.running && (
        <div className="flex h-9 shrink-0 items-center gap-3 border-b px-4">
          <span className="shrink-0">
            {state.job.kind === "write" ? "Writing" : "Recalculating"}…
          </span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary transition-[width]"
              style={{
                width: `${(100 * state.job.done) / Math.max(1, state.job.total)}%`,
              }}
            />
          </div>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {state.job.done} of {plural(state.job.total, "font")}
          </span>
          <Button
            variant="invisible"
            onClick={() => call(() => api.infoCancel(tab))}
          >
            <SquareCircleIcon /> Stop
          </Button>
        </div>
      )}

      {names ? (
        <NamesView
          rows={rows}
          grouped={grouped}
          selected={selected}
          focus={focus}
          records={state.records}
          disabled={running}
          onFocus={setFocus}
          onToggle={toggle}
          onSetMany={setMany}
          onSet={setRecord}
          onDelete={deleteRecord}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <Table
            focus={hasBits && bitsOpen ? (bitsRow?.id ?? null) : null}
            onFocus={setFocus}
            state={state}
            rows={rows}
            grouped={grouped}
            selected={selected}
            hidden={hidden}
            disabled={running}
            editing={editing}
            setEditing={setEditing}
            onToggle={toggle}
            onSetMany={setMany}
            onSet={edit}
          />
          {hasBits && bitsOpen && (
            <BitsPanel
              tab={tab}
              row={bitsRow}
              targets={
                bitsRow
                  ? selected.has(bitsRow.id)
                    ? rows.filter((r) => selected.has(r.id))
                    : [bitsRow]
                  : []
              }
              columns={columns}
              disabled={running}
              onSet={edit}
              onClose={() => setBitsOpen(false)}
            />
          )}
        </div>
      )}

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="min-w-0 truncate text-muted-foreground">
          {names
            ? "Click a string to edit it; the commands go to the checked fonts, else to all"
            : tab === "head"
              ? "Bold, Italic, Underline and Outline are set in macStyle and fsSelection together; the rest is only shown"
              : tab === "CFF"
                ? "Click a name to edit it; with fonts selected, edits and commands go to them"
                : "Click a value to edit it; with fonts selected, the edit goes to all of them"}
        </span>
        {ids.length > 0 && (
          <span className="flex items-center gap-1 text-muted-foreground">
            {plural(ids.length, "font")} selected
            <button
              className="rounded-sm p-0.5 hover:bg-accent"
              onClick={() => setSelected(new Set())}
              aria-label="Clear the selection"
              title="Clear the selection"
            >
              <XIcon className="size-3.5" />
            </button>
          </span>
        )}
        <span className="text-muted-foreground">
          {changedCells
            ? `${plural(changedCells, names ? "name" : "value")} changed in ${plural(changedFonts, "font")}`
            : state.edited
              ? "No changes in this table"
              : "No changes"}
        </span>
        <div className="flex-1" />
        <Button
          variant="primary"
          disabled={running || !state.edited}
          onClick={() => setWriteOpen(true)}
        >
          Write {plural(state.edited, "changed font")}…
        </Button>
      </footer>

      <OpDialog
        op={asking}
        title={
          asking && isRecalc(asking.id)
            ? `Recalculate ${asking.title}`
            : undefined
        }
        scope={scope}
        action={actionOf(asking)}
        icon={asking && isRecalc(asking.id) ? <SyncIcon /> : undefined}
        nameIds={state.menus?.name_ids}
        onClose={() => setAsking(null)}
        onRun={(params) => {
          const op = asking!.id;
          setAsking(null);
          call(() =>
            isRecalc(op)
              ? api.infoRecalc(
                  tab,
                  ids,
                  op,
                  params as Record<string, InfoValue>,
                )
              : api.infoCommand(tab, ids, op, params),
          );
        }}
      />
      <WriteDialog
        open={writeOpen}
        onOpenChange={setWriteOpen}
        folder={folder}
        count={state.edited}
        onWrite={(outputDir, save) => {
          setWriteOpen(false);
          call(() =>
            api.infoWrite(tab, outputDir, save.reorderTables, save.stamp),
          );
        }}
        onError={(m) => setToast({ text: m, error: true })}
      />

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
            <button onClick={() => setToast(null)} aria-label="Close">
              <XIcon className="size-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const nowOf = (row: InfoRow, key: string) => row.values[key] ?? null;
const afterOf = (row: InfoRow, key: string) =>
  row.after ? (row.after[key] ?? null) : nowOf(row, key);

/**
 * A group of columns as the table shows it, with its grid columns: one per column, or one for the
 * whole group (flags, menu). Their ids are the keys of their widths.
 */
type Segment = {
  group: InfoGroup;
  columns: InfoColumn[];
  cells: { id: string; width: number; min: number }[];
};
const CHIP = 24;

/** The width of a column: by the kind of its values, wide enough for its title. */
const columnWidth = (c: InfoColumn) =>
  c.width
    ? c.width
    : c.kind === "string"
      ? 160
      : c.kind === "text"
        ? 108
        : c.kind === "choice" && !numeric(c)
          ? 180
          : Math.max(
              numeric(c) && c.kind === "choice" ? 76 : 88,
              Math.ceil(c.name.length * 7.2) + 28,
            );

function segmentsOf(state: InfoState, hidden: Set<string>): Segment[] {
  const byKey = new Map(state.columns.map((c) => [c.key, c]));
  return state.groups
    .filter((g) => !hidden.has(g.id))
    .map((group): Segment => {
      const columns = group.columns
        .map((k) => byKey.get(k))
        .filter((c): c is InfoColumn => Boolean(c));
      const chips = columns.length * CHIP + (columns.length - 1) * 4 + 24;
      const cells =
        group.kind === "menu"
          ? [{ id: group.id, width: 212, min: 96 }]
          : group.kind === "flags"
            ? // Wide enough for the title too (two letters are narrower than "Style (macStyle)"),
              // never narrower than the letters.
              [
                {
                  id: group.id,
                  width: Math.max(
                    chips,
                    Math.ceil(group.title.length * 7.2) + 28,
                  ),
                  min: chips,
                },
              ]
            : columns.map((c) => ({
                id: c.key,
                width: columnWidth(c),
                min: 48,
              }));
      return { group, columns, cells };
    })
    .filter((s) => s.columns.length > 0);
}

/**
 * The values of the fonts, one row per font, by groups of columns: the flags as letters, the
 * groups that are not needed hidden.
 */
function Table(props: {
  focus: number | null;
  onFocus: (id: number) => void;
  state: InfoState;
  rows: InfoRow[];
  grouped: boolean;
  selected: Set<number>;
  hidden: Set<string>;
  disabled: boolean;
  editing: { id: number; key: string } | null;
  setEditing: (e: { id: number; key: string } | null) => void;
  onToggle: (id: number, shift: boolean) => void;
  onSetMany: (ids: number[], on: boolean) => void;
  onSet: (row: InfoRow, column: InfoColumn, value: InfoValue) => void;
}) {
  const { state, rows, selected } = props;
  const segments = segmentsOf(state, props.hidden);
  const cells = segments.flatMap((s) => s.cells);
  const widths = useColumnWidths("fontthings.info.widths", {
    file: 240,
    ...Object.fromEntries(cells.map((c) => [c.id, c.width])),
  });
  const resize = (id: string) =>
    widths.resize(id, cells.find((c) => c.id === id)?.min ?? 160);
  const template = gridColumns(
    ["file", ...cells.map((c) => c.id)].map(widths.width),
  );
  const lastId = cells.at(-1)?.id;
  // The lines of the groups are on the left of their first cells: the titles' lines too.
  const line = (id: string) => (id === lastId ? "both" : "left");
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const cellClass = (c: InfoColumn, first: boolean) =>
    cn(
      "flex h-full min-w-0 items-center px-3",
      numeric(c)
        ? "justify-end"
        : c.kind === "flag"
          ? "justify-center"
          : "justify-start",
      first && "border-l",
    );
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="sticky top-0 z-20 min-w-fit bg-muted">
        <div
          className="grid h-7 min-w-fit"
          style={{ gridTemplateColumns: template }}
        >
          <div className="sticky left-0 z-10 bg-muted" />
          {segments.map((s) => (
            <div
              key={s.group.id}
              style={{ gridColumn: `span ${s.cells.length}` }}
              className={cn(
                "flex min-w-0 items-end border-l px-3 pb-0.5 text-xs font-semibold",
                s.cells.at(-1)?.id === lastId && "border-r",
              )}
            >
              <span className="truncate">{s.group.title}</span>
            </div>
          ))}
        </div>
        <div
          role="row"
          className={cn("grid min-w-fit", headerRowClass)}
          style={{ gridTemplateColumns: template }}
        >
          <HeaderCell
            className="sticky left-0 z-10 gap-3 bg-muted"
            line="none"
            resize={resize("file")}
          >
            <span className="flex items-center gap-3">
              <Checkbox
                checked={allOn}
                onCheckedChange={(v) =>
                  props.onSetMany(
                    rows.map((r) => r.id),
                    v === true,
                  )
                }
                aria-label="Select all"
              />
              File
            </span>
          </HeaderCell>
          {segments.map((s) =>
            s.group.kind === "flags" ? (
              <HeaderCell
                key={s.group.id}
                line={line(s.group.id)}
                resize={resize(s.group.id)}
              >
                <span className="flex items-center gap-1">
                  {s.columns.map((c) => (
                    <span
                      key={c.key}
                      className="w-6 text-center font-mono text-xs"
                      title={`${c.name} (${c.field})`}
                    >
                      {c.letter}
                    </span>
                  ))}
                </span>
              </HeaderCell>
            ) : s.group.kind === "menu" ? (
              <HeaderCell
                key={s.group.id}
                line={line(s.group.id)}
                resize={resize(s.group.id)}
                title={s.columns
                  .map((c) => `${c.letter || c.name}: ${c.name} (${c.field})`)
                  .join("\n")}
              >
                {[
                  s.columns[0].name,
                  ...s.columns.slice(1).map((c) => c.letter),
                ].join(" · ")}
              </HeaderCell>
            ) : (
              s.columns.map((c) => (
                <HeaderCell
                  key={c.key}
                  align={
                    numeric(c)
                      ? "end"
                      : c.kind === "flag"
                        ? "center"
                        : undefined
                  }
                  line={line(c.key)}
                  resize={resize(c.key)}
                  title={`${c.field}${c.help ? ` — ${c.help}` : ""}`}
                >
                  {c.name}
                </HeaderCell>
              ))
            ),
          )}
        </div>
      </div>
      {rows.length === 0 && (
        <div className="px-4 py-6 text-muted-foreground">
          {state.rows.length
            ? "No font matches the filter."
            : "No fonts in this folder."}
        </div>
      )}
      {rows.map((r, i) => {
        const family =
          props.grouped && (i === 0 || rows[i - 1].family !== r.family);
        const familyIds = family
          ? rows.filter((g) => g.family === r.family).map((g) => g.id)
          : [];
        const on = selected.has(r.id);
        return (
          <Fragment key={r.id}>
            {family && (
              <div
                className="grid h-9 min-w-fit border-b bg-muted"
                style={{ gridTemplateColumns: template }}
              >
                <div className="sticky left-0 z-10 flex items-center gap-3 bg-muted px-3 whitespace-nowrap">
                  <Checkbox
                    checked={familyIds.every((id) => selected.has(id))}
                    onCheckedChange={(v) =>
                      props.onSetMany(familyIds, v === true)
                    }
                    aria-label={`Select ${r.family}`}
                  />
                  <span className="font-semibold">
                    {r.family || "No family name"}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {plural(familyIds.length, "font")}
                  </span>
                </div>
              </div>
            )}
            <div
              data-file={r.file}
              aria-current={props.focus === r.id || undefined}
              onClick={() => props.onFocus(r.id)}
              className={cn(
                "group relative grid h-9 min-w-fit border-b",
                on ? "bg-selection" : "bg-background hover:bg-accent",
              )}
              style={{ gridTemplateColumns: template }}
            >
              {/* Opaque, unlike the row's translucent colors: the columns scrolled under it must not show through. */}
              <div
                className={cn(
                  "sticky left-0 z-10 flex min-w-0 items-center gap-3 bg-background px-3",
                  on
                    ? "bg-[image:linear-gradient(var(--selection),var(--selection))]"
                    : "group-hover:bg-[image:linear-gradient(var(--accent),var(--accent))]",
                )}
              >
                {props.focus === r.id && (
                  <span className="absolute inset-y-0 left-0 w-1 bg-primary" />
                )}
                <Checkbox
                  checked={on}
                  onClick={(e) => {
                    e.preventDefault();
                    props.onToggle(r.id, e.shiftKey);
                  }}
                  aria-label={`Select ${r.file}`}
                />
                <span className="truncate" title={r.file}>
                  {r.file}
                </span>
                {(r.error || r.messages.length > 0) && (
                  <span
                    title={[r.error, ...r.messages].filter(Boolean).join("\n")}
                    className={r.error ? "text-destructive" : "text-attention"}
                  >
                    <AlertIcon className="size-4" />
                  </span>
                )}
              </div>
              {segments.map((s) =>
                s.group.kind === "flags" ? (
                  <FlagChips
                    key={s.group.id}
                    columns={s.columns}
                    row={r}
                    disabled={props.disabled}
                    onSet={(c, v) => props.onSet(r, c, v)}
                  />
                ) : s.group.kind === "menu" ? (
                  <MenuCell
                    key={s.group.id}
                    columns={s.columns}
                    row={r}
                    disabled={props.disabled}
                    onSet={(c, v) => props.onSet(r, c, v)}
                  />
                ) : (
                  s.columns.map((c, i) => (
                    <Cell
                      key={c.key}
                      column={c}
                      row={r}
                      className={cellClass(c, i === 0)}
                      disabled={props.disabled}
                      editing={
                        props.editing?.id === r.id &&
                        props.editing.key === c.key
                      }
                      onStartEdit={() =>
                        props.setEditing({ id: r.id, key: c.key })
                      }
                      onCancel={() => props.setEditing(null)}
                      onSet={(v) => props.onSet(r, c, v)}
                    />
                  ))
                ),
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * A flag as a letter, light as GitHub's toggles: grey background = on, faded letter = off; blue = it
 * changes on writing (struck through = it is cleared).
 */
function chipClass(on: boolean, changed: boolean) {
  if (changed)
    return on
      ? "bg-selection text-accent-text ring-1 ring-inset ring-primary/60"
      : "text-accent-text line-through";
  return on ? "bg-pressed text-foreground" : "text-muted-foreground/45";
}

function FlagChips(props: {
  columns: InfoColumn[];
  row: InfoRow;
  disabled: boolean;
  onSet: (column: InfoColumn, value: InfoValue) => void;
}) {
  const { row } = props;
  return (
    <div className="flex h-full items-center gap-1 border-l px-3">
      {props.columns.map((c) => {
        const now = nowOf(row, c.key);
        const after = afterOf(row, c.key);
        const changed = row.after !== null && after !== now;
        if (now === null)
          return (
            <span
              key={c.key}
              className="w-6 text-center text-muted-foreground"
              title={`${c.name}: not in this OS/2 version`}
            >
              —
            </span>
          );
        const locked = c.set_only && after === true;
        if (!c.editable)
          return (
            <span
              key={c.key}
              data-key={c.key}
              title={`${c.name} (${c.field}): ${after ? "on" : "off"}${changed ? ` (now ${now ? "on" : "off"})` : ""}`}
              className={cn(
                "grid size-6 cursor-default place-items-center rounded-[3px] font-mono text-xs font-semibold",
                chipClass(after === true, changed),
              )}
            >
              {c.letter}
            </span>
          );
        return (
          <button
            key={c.key}
            data-key={c.key}
            disabled={props.disabled}
            onClick={() => {
              if (!locked) props.onSet(c, !after);
            }}
            title={`${c.name} (${c.field}): ${after ? "on" : "off"}${changed ? ` (now ${now ? "on" : "off"})` : ""}${locked ? " — set Italic or Bold to clear it" : ""}`}
            className={cn(
              "grid size-6 place-items-center rounded-[3px] font-mono text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
              chipClass(after === true, changed),
              !locked &&
                "hover:ring-1 hover:ring-pressed-border hover:ring-inset",
            )}
          >
            {c.letter}
          </button>
        );
      })}
    </div>
  );
}

/** A value and the flags after it in one cell (the embedding level and the bits of fsType), set from one menu. */
function MenuCell(props: {
  columns: InfoColumn[];
  row: InfoRow;
  disabled: boolean;
  onSet: (column: InfoColumn, value: InfoValue) => void;
}) {
  const { row } = props;
  const level = props.columns.find((c) => c.kind === "choice");
  const bits = props.columns.filter((c) => c.kind === "flag");
  if (!level) return <div className="border-l" />;
  const now = nowOf(row, level.key);
  const after = afterOf(row, level.key);
  const changed = row.after !== null && after !== now;
  const badges = bits
    .map((c) => ({ c, now: nowOf(row, c.key), after: afterOf(row, c.key) }))
    .filter((b) => b.now === true || b.after === true)
    .map((b) => (
      <span
        key={b.c.key}
        title={`${b.c.name} (${b.c.field})`}
        className={cn(
          "rounded-[3px] px-1 font-mono text-xs leading-4 font-semibold",
          chipClass(b.after === true, row.after !== null && b.after !== b.now),
        )}
      >
        {b.c.letter}
      </span>
    ));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={props.disabled || now === null}>
        <button
          data-key={level.key}
          className="flex h-full min-w-0 items-center gap-1.5 border-l px-3 text-left outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          {changed ? (
            <span className="flex min-w-0 items-center gap-1">
              <span className="truncate text-muted-foreground">
                {show(level, now, true)}
              </span>
              <span className="text-muted-foreground">→</span>
              <span className="truncate font-semibold text-primary">
                {show(level, after, true)}
              </span>
            </span>
          ) : (
            <span className="truncate">{show(level, now)}</span>
          )}
          {badges}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>{level.name}</DropdownMenuLabel>
        {level.choices.map(([value, label]) => (
          <DropdownMenuItem
            key={value}
            onSelect={() => props.onSet(level, value)}
          >
            <CheckIcon
              className={cn("size-4", value !== after && "invisible")}
            />
            {label}
            {value === now && (
              <span className="ml-auto pl-4 text-xs text-muted-foreground">
                now
              </span>
            )}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {bits.map((c) => {
          const on = afterOf(row, c.key) === true;
          return (
            <DropdownMenuItem key={c.key} onSelect={() => props.onSet(c, !on)}>
              <CheckIcon className={cn("size-4", !on && "invisible")} />
              {c.name}
              <span className="ml-auto pl-4 font-mono text-xs text-muted-foreground">
                {c.letter}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A value as the table shows it. */
function show(column: InfoColumn, value: InfoValue, changed = false): string {
  if (value === null || value === undefined) return "—";
  if (column.kind === "flag") return value ? "✓" : changed ? "–" : "";
  if (column.kind === "choice")
    return column.choices.find(([v]) => v === value)?.[1] ?? String(value);
  if (column.kind === "float" && typeof value === "number")
    return String(Number(value.toFixed(2)));
  return String(value);
}

/** A value of a font: now, or now → after when an edit changes it; click to edit it. */
function Cell(props: {
  column: InfoColumn;
  row: InfoRow;
  className: string;
  disabled: boolean;
  editing: boolean;
  onStartEdit: () => void;
  onCancel: () => void;
  onSet: (value: InfoValue) => void;
}) {
  const { column, row } = props;
  const now = row.values[column.key] ?? null;
  const after = row.after ? (row.after[column.key] ?? null) : now;
  const changed = row.after !== null && after !== now;
  const mono = column.kind === "text" || numeric(column);
  // A name is too long for "old → new": the new one alone (the old one in the tooltip), or the
  // old one struck when it is deleted.
  const content =
    changed && column.kind === "string" ? (
      after === null ? (
        <span className="truncate text-primary line-through">
          {show(column, now)}
        </span>
      ) : (
        <span className="truncate font-semibold text-primary">
          {show(column, after)}
        </span>
      )
    ) : changed ? (
      <span className="flex min-w-0 items-center gap-1">
        <span
          className={cn(
            "truncate text-muted-foreground",
            mono && "font-mono text-xs",
          )}
        >
          {show(column, now, true)}
        </span>
        <span className="text-muted-foreground">→</span>
        <span
          className={cn(
            "truncate font-semibold",
            mono && "font-mono text-xs",
            "text-primary",
          )}
        >
          {show(column, after, true)}
        </span>
      </span>
    ) : (
      <span
        className={cn(
          "truncate",
          mono && "font-mono text-xs",
          now === null && "text-muted-foreground",
        )}
      >
        {show(column, now)}
      </span>
    );
  // A name of CFF can be set where the font has none (the full name); the fonts without the
  // table have no value at all.
  const hasTable = Object.values(row.values).some((v) => v !== null);
  const editable =
    column.editable &&
    (now !== null || (column.kind === "string" && hasTable)) &&
    !props.disabled;
  const title = !column.editable
    ? column.recalc
      ? "Recalculated only: use Recalculate"
      : "Only shown: ftcli doesn't set it"
    : column.set_only && after
      ? "Set Italic or Bold to clear it"
      : undefined;

  if (!editable)
    return (
      <div
        data-key={column.key}
        className={cn(props.className, "cursor-default")}
        title={title}
      >
        {content}
      </div>
    );

  if (column.kind === "flag")
    return (
      <button
        data-key={column.key}
        className={cn(
          props.className,
          "outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring",
        )}
        title={title ?? (after ? "Click to clear" : "Click to set")}
        onClick={() => {
          if (column.set_only && after) return;
          props.onSet(!after);
        }}
      >
        {content}
      </button>
    );

  if (column.kind === "choice")
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            data-key={column.key}
            className={cn(
              props.className,
              "outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring",
            )}
          >
            {content}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {column.choices.map(([value, label]) => (
            <DropdownMenuItem
              key={value}
              // The OS/2 version only goes up.
              disabled={
                column.key === "os2.version" &&
                typeof now === "number" &&
                value < now
              }
              onSelect={() => props.onSet(value)}
            >
              <span className={cn(value === after && "font-semibold")}>
                {label}
              </span>
              {value === now && (
                <span className="ml-auto text-xs text-muted-foreground">
                  now
                </span>
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );

  if (props.editing)
    return (
      <EditBox
        column={column}
        value={after}
        className={props.className}
        onCancel={props.onCancel}
        onSet={props.onSet}
      />
    );
  return (
    <button
      data-key={column.key}
      className={cn(
        props.className,
        "outline-none hover:bg-button-hover focus-visible:ring-2 focus-visible:ring-ring",
      )}
      // A name may not fit: the whole of it.
      title={
        column.kind === "string"
          ? changed
            ? `${show(column, now)} → ${show(column, after)}`
            : show(column, now)
          : column.help
      }
      onClick={props.onStartEdit}
    >
      {content}
    </button>
  );
}

/** A number or a text typed in the cell: Enter sets it, Escape leaves it. */
function EditBox(props: {
  column: InfoColumn;
  value: InfoValue;
  className: string;
  onCancel: () => void;
  onSet: (value: InfoValue) => void;
}) {
  const [text, setText] = useState(String(props.value ?? ""));
  const done = useRef(false);
  const commit = () => {
    if (done.current) return;
    done.current = true;
    const t = text.trim();
    if (t === String(props.value ?? "")) return props.onCancel();
    if (props.column.kind === "int" || props.column.kind === "float") {
      // A decimal comma is read as a point.
      const n = Number(t.replace(",", "."));
      if (
        !t ||
        !Number.isFinite(n) ||
        (props.column.kind === "int" && !Number.isInteger(n))
      )
        return props.onCancel();
      return props.onSet(n);
    }
    props.onSet(t);
  };
  return (
    <div data-key={props.column.key} className={cn(props.className, "px-1")}>
      <input
        autoFocus
        className={cn(
          "h-7 w-full rounded-sm border border-ring bg-background px-2 outline-none",
          props.column.kind === "string"
            ? "text-left"
            : "text-right font-mono text-xs",
        )}
        value={text}
        inputMode={
          props.column.kind === "int"
            ? "numeric"
            : props.column.kind === "float"
              ? "decimal"
              : undefined
        }
        maxLength={props.column.kind === "text" ? 4 : undefined}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            done.current = true;
            props.onCancel();
          }
        }}
      />
    </div>
  );
}

/** The label of the button that runs a command of a dialog. */
function actionOf(op: InfoOp | null): string {
  if (!op) return "";
  if (op.id.startsWith("name.build")) return "Build";
  if (op.id.startsWith("name.del")) return "Delete";
  if (op.id === "name.find-replace" || op.id === "cff.find-replace")
    return "Replace";
  if (op.id === "name.set-name") return "Add";
  return "Recalculate";
}

/** The commands of the CFF tab: ftcli cff find-replace and del-names, on the selected fonts, else on all. */
function CommandButtons(props: {
  menus: NonNullable<InfoState["menus"]>;
  count: number;
  running: boolean;
  undo: boolean;
  onRun: (op: InfoOp) => void;
  onUndo: () => void;
}) {
  const find = props.menus.others["cff.find-replace"];
  return (
    <>
      {find && (
        <Button disabled={props.running} onClick={() => props.onRun(find)}>
          <Replace /> Find and replace…
        </Button>
      )}
      {props.menus.delete.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button disabled={props.running}>
              <TrashIcon /> Delete{" "}
              <ChevronDownIcon className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>
              {props.count
                ? `From the ${plural(props.count, "selected font")}`
                : "From all the fonts"}
            </DropdownMenuLabel>
            {props.menus.delete.map((op) => (
              <DropdownMenuItem
                key={op.title}
                variant="danger"
                onSelect={() => props.onRun(op)}
                title={op.command}
              >
                {op.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Button
        disabled={props.running || !props.undo}
        onClick={props.onUndo}
        title="Take back the last command, of this tab or of the name tab"
      >
        <UndoIcon /> Undo
      </Button>
    </>
  );
}

/** The commands of the name tab: ftcli name, on the checked fonts, else on all. */
function NamesToolbar(props: {
  menus: NonNullable<InfoState["menus"]>;
  filter: string;
  setFilter: (value: string) => void;
  count: number;
  running: boolean;
  undo: boolean;
  pending: number;
  onRun: (op: InfoOp) => void;
  onUndo: () => void;
  onReset: () => void;
}) {
  const { menus } = props;
  const label = (
    <DropdownMenuLabel>
      {props.count
        ? `For the ${plural(props.count, "checked font")}`
        : "For all the fonts"}
    </DropdownMenuLabel>
  );
  const others = (id: string) => menus.others[id];
  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
      <div className="relative w-64 min-w-28 shrink">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={props.filter}
          onChange={(e) => props.setFilter(e.target.value)}
          placeholder="Filter by file or family"
          className="pl-8"
        />
      </div>
      <div className="ml-2 flex shrink-0 items-center gap-2">
        <Button
          disabled={props.running}
          onClick={() => props.onRun(others("name.set-name"))}
        >
          <PlusIcon /> Add name…
        </Button>
        <Button
          disabled={props.running}
          onClick={() => props.onRun(others("name.find-replace"))}
        >
          <Replace /> Find and replace…
        </Button>
        <Button
          disabled={props.running}
          onClick={() => props.onRun(others("name.strip-names"))}
          title="Remove the spaces at the start and end of the names"
        >
          Strip spaces
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button disabled={props.running}>
              <TrashIcon /> Delete{" "}
              <ChevronDownIcon className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {label}
            {menus.delete.map((op) => (
              <DropdownMenuItem
                key={op.id}
                variant="danger"
                onSelect={() => props.onRun(op)}
              >
                {op.title}
                {op.params.length > 0 && "…"}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button disabled={props.running}>
              <ToolsIcon /> Build{" "}
              <ChevronDownIcon className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {label}
            {menus.build.map((op) => (
              <DropdownMenuItem key={op.id} onSelect={() => props.onRun(op)}>
                {op.title}
                {op.params.length > 0 && "…"}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex-1" />
      <Button
        disabled={props.running || !props.undo}
        onClick={props.onUndo}
        title="Take back the last command, of this tab or of the CFF one"
      >
        <UndoIcon /> Undo
      </Button>
      <Button
        disabled={props.running || !props.pending}
        onClick={props.onReset}
        title={
          props.count
            ? "Drop the edits of the checked fonts"
            : "Drop all the edits"
        }
      >
        <UndoIcon /> Reset
      </Button>
    </div>
  );
}

/** Where the edited fonts go: over the fonts, or copies in a folder. */
function WriteDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folder: Folder;
  count: number;
  onWrite: (outputDir: string | null, save: SaveChoices) => void;
  onError: (message: string) => void;
}) {
  const [copies, setCopies] = useState(false);
  const [outputDir, setOutputDir] = useState("");
  const [save, setSave] = useSaveChoices();
  useEffect(() => {
    if (props.open)
      setOutputDir((d) => d || joinPath(props.folder.path, "edited"));
  }, [props.open, props.folder.path]);
  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder();
      if (picked) setOutputDir(picked);
    } catch (e) {
      props.onError(message(e));
    }
  };
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Write {plural(props.count, "changed font")}</DialogTitle>
          <DialogDescription>
            The edits are written with the operations of ftcli, in the same
            order for every font, and each font is saved once. The dialog closes
            at once: the progress is shown on the page, and the report in the
            log.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-3">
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
          <SaveChoicesFields
            className="border-t pt-3"
            value={save}
            onChange={setSave}
          />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button
            variant="primary"
            disabled={copies && !outputDir.trim()}
            onClick={() =>
              props.onWrite(copies ? outputDir.trim() : null, save)
            }
          >
            Write
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
