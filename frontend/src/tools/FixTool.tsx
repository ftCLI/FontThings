import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertIcon,
  CheckCircleIcon,
  ChecklistIcon,
  DashIcon,
  SyncIcon,
  ToolsIcon,
  XCircleIcon,
  XIcon,
} from "@primer/octicons-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { JobBar } from "@/components/job-bar";
import { NumberField, limitsText } from "@/components/number-field";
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
import { Select } from "@/components/ui/select";
import { Radio } from "@/components/ui/radio";
import { PanelResizer, usePanelWidth } from "@/components/ui/panel-resizer";
import {
  api,
  isBrowserMode,
  type Fix,
  type FixParam,
  type FixReport,
  type FixResult,
  type FixState,
  type Folder,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type Counts = { needed: number[]; ok: number[]; na: number[]; error: number[] };

/** The fonts of each status, for one fix. */
function countsOf(state: FixState, fixId: string): Counts {
  const counts: Counts = { needed: [], ok: [], na: [], error: [] };
  for (const [id, report] of Object.entries(state.results ?? {})) {
    const status = report[fixId]?.status;
    const key = status === "n/a" ? "na" : status;
    if (key) counts[key].push(Number(id));
  }
  return counts;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** Check and fix: the fixes of `ftcli fix`, checked on every font in memory, applied to the chosen fonts. */
export function FixTool(props: {
  folder: Folder;
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const { folder, onChanged, onError } = props;
  const [state, setState] = useState<FixState | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [focusId, setFocusId] = useState<string | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const running = Boolean(state?.job?.running);
  const lastResults = useRef<FixState["results"]>(null);

  const call = useCallback(
    async (fn: () => Promise<FixState>) => {
      try {
        setState(await fn());
      } catch (e) {
        onError(e instanceof Error ? e.message : String(e));
      }
    },
    [onError],
  );

  // Nothing is checked until asked: with many fonts a check takes a while.
  useEffect(() => {
    api
      .fixState()
      .then(setState)
      .catch((e) => onError(e instanceof Error ? e.message : String(e)));
  }, [folder.path, onError]);

  // While a check or a fix runs, ask for its progress; when it ends, the folder may have changed.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const s = await api.fixState();
      setState(s);
      if (!s.job?.running) onChanged();
    }, 250);
    return () => clearInterval(timer);
  }, [running, onChanged]);

  // New results: select the fixes that some font needs.
  useEffect(() => {
    if (!state?.results || state.results === lastResults.current) return;
    lastResults.current = state.results;
    setSelected(
      new Set(
        state.catalog
          .filter((f) => countsOf(state, f.id).needed.length > 0)
          .map((f) => f.id),
      ),
    );
  }, [state]);

  const fixes = state?.catalog ?? [];
  const counts = useMemo(
    () =>
      Object.fromEntries(
        fixes.map((f) => [f.id, state ? countsOf(state, f.id) : null]),
      ),
    [fixes, state],
  );
  const needed = fixes.filter((f) => (counts[f.id]?.needed.length ?? 0) > 0);
  const rest = fixes.filter((f) => !needed.includes(f));
  const focused = fixes.find((f) => f.id === focusId) ?? needed[0] ?? fixes[0];
  // The fonts that will change: those that need one of the selected fixes.
  const fontIds = [
    ...new Set([...selected].flatMap((id) => counts[id]?.needed ?? [])),
  ].sort((a, b) => a - b);

  if (!state)
    return (
      <div className="grid h-full place-items-center text-muted-foreground">
        Reading the fixes…
      </div>
    );
  const unchecked = state.results && !state.stale ? state.unchecked.length : 0;

  const row = (fix: Fix) => {
    const c = counts[fix.id];
    const checked = selected.has(fix.id);
    return (
      <div
        key={fix.id}
        onClick={() => setFocusId(fix.id)}
        className={cn(
          "flex gap-3 border-b px-4 py-2.5",
          focused?.id === fix.id ? "bg-selection" : "hover:bg-accent/60",
        )}
      >
        <Checkbox
          className="mt-0.5"
          checked={checked}
          disabled={running}
          aria-label={`Apply ${fix.title}`}
          onClick={(e) => e.stopPropagation()}
          onCheckedChange={(v) => {
            const next = new Set(selected);
            if (v === true) next.add(fix.id);
            else next.delete(fix.id);
            setSelected(next);
          }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="font-semibold">{fix.title}</span>
            <code className="font-mono text-xs text-muted-foreground">
              fix {fix.name}
            </code>
          </div>
          <div className="text-muted-foreground">{fix.summary}</div>
          {fix.params.length > 0 && (
            <div
              className="mt-3 grid max-w-2xl gap-3"
              onClick={(e) => e.stopPropagation()}
            >
              {fix.params.map((p) => (
                <ParamInput
                  key={p.name}
                  param={p}
                  value={state.params[fix.id]?.[p.name]}
                  disabled={running}
                  onChange={(v) =>
                    call(() => api.fixSetParam(fix.id, p.name, v))
                  }
                />
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-start gap-1.5">
          {fix.scope.map((s) => (
            <Badge key={s}>{s}</Badge>
          ))}
          {c && c.error.length > 0 && (
            <Badge variant="danger">{plural(c.error.length, "error")}</Badge>
          )}
          {c &&
            state.results &&
            (c.needed.length > 0 ? (
              <Badge variant="attention">
                {c.needed.length} of {plural(folder.fonts.length, "font")}
              </Badge>
            ) : c.ok.length > 0 ? (
              <Badge variant="success">ok</Badge>
            ) : (
              c.error.length === 0 && (
                <Badge variant="secondary">not applicable</Badge>
              )
            ))}
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <span className="flex-1 truncate text-muted-foreground">
          {!state.results
            ? `${running ? "" : "Not checked yet. "}The check runs every fix on copies of the fonts in memory: nothing is written until you apply.`
            : state.stale
              ? "Some values changed after the last check: check again to see their effect."
              : unchecked
                ? `${plural(unchecked, "font was", "fonts were")} written by another tool after the last check: check ${unchecked === 1 ? "it" : "them"} again.`
                : "Checked on copies of the fonts in memory: nothing is written until you apply."}
        </span>
        {running ? null : !state.results ? (
          <Button
            variant="primary"
            disabled={!folder.fonts.length}
            onClick={() => call(api.fixCheck)}
          >
            <ChecklistIcon /> Check {plural(folder.fonts.length, "font")}
          </Button>
        ) : unchecked ? (
          <Button variant="primary" onClick={() => call(api.fixCheck)}>
            <SyncIcon /> Check {plural(unchecked, "changed font")}
          </Button>
        ) : (
          <Button
            variant={state.stale ? "primary" : "default"}
            onClick={() => call(api.fixCheck)}
          >
            <SyncIcon /> Check again
          </Button>
        )}
      </div>
      {state.job?.running && (
        <JobBar
          doing={state.job.kind === "check" ? "Checking" : "Fixing"}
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
                  title: "Stop the fix?",
                  kept: "The fonts already saved stay.",
                  current: "The one being fixed is finished first.",
                  left: "{n} are not fixed.",
                  button: "Stop",
                }
          }
          onPause={(paused) => call(() => api.fixPause(paused))}
          onStop={() => call(api.fixCancel)}
        />
      )}
      {state.report && !running && <ReportBar report={state.report} />}

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto">
          {state.results && (
            <>
              <SectionTitle>Needed · {needed.length}</SectionTitle>
              {needed.length === 0 && (
                <div className="border-b px-4 py-3 text-muted-foreground">
                  No font needs a fix.
                </div>
              )}
              {needed.map(row)}
              <SectionTitle>Nothing to fix · {rest.length}</SectionTitle>
              {rest.map(row)}
            </>
          )}
          {!state.results && fixes.map(row)}
        </div>
        {focused && <FixPanel fix={focused} state={state} folder={folder} />}
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-5 border-t px-4">
        <span className="flex items-center gap-1">
          <span className="text-muted-foreground">
            {plural(selected.size, "fix", "fixes")} selected
          </span>
          {selected.size > 0 && (
            <Button
              variant="invisible"
              size="sm"
              className="px-1.5 text-muted-foreground"
              title="Clear selection"
              aria-label="Clear selection"
              disabled={running}
              onClick={() => setSelected(new Set())}
            >
              <XIcon />
            </Button>
          )}
        </span>
        <span className="text-muted-foreground">
          {plural(fontIds.length, "font")} will change
        </span>
        <div className="flex-1" />
        <Button
          variant="primary"
          disabled={
            running || !state.results || !selected.size || !fontIds.length
          }
          onClick={() => setApplyOpen(true)}
        >
          <ToolsIcon /> Apply {plural(selected.size, "fix", "fixes")} to{" "}
          {plural(fontIds.length, "font")}…
        </Button>
      </footer>

      <ApplyDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        folder={folder}
        fixes={fixes.filter((f) => selected.has(f.id))}
        fontCount={fontIds.length}
        onApply={(outputDir, save) => {
          setApplyOpen(false);
          // Fixes in the order of the list.
          call(() =>
            api.fixApply(
              fixes.filter((f) => selected.has(f.id)).map((f) => f.id),
              fontIds,
              outputDir,
              save.reorderTables,
              save.stamp,
            ),
          );
        }}
        onError={onError}
      />
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 border-b bg-muted px-4 py-1.5 text-xs font-semibold text-muted-foreground">
      {children}
    </div>
  );
}

/**
 * A parameter of a fix or a command, as the options of the Converter (Primer's FormControl): a check
 * box with its label and help, or the label in semibold over the field (a menu of choices, a number
 * with its limits, names), with the help under it.
 */
export function ParamInput(props: {
  param: FixParam;
  value: unknown;
  disabled: boolean;
  onChange: (value: unknown) => void;
}) {
  const { param: p } = props;
  const label =
    p.label || p.name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  const help = p.help ? (
    <span className="text-xs text-muted-foreground">{p.help}</span>
  ) : null;
  if (p.type === "bool")
    return (
      <label className="flex items-start gap-2.5" title={p.flag}>
        <Checkbox
          className="mt-0.5"
          checked={props.value === true}
          disabled={props.disabled}
          onCheckedChange={(v) => props.onChange(v === true)}
        />
        <span className="min-w-0">
          <span className={cn(props.disabled && "text-muted-foreground")}>
            {label}
          </span>
          {p.help && (
            <span className="block text-xs text-muted-foreground">
              {p.help}
            </span>
          )}
        </span>
      </label>
    );
  // A small integer range is a choice too (italic-angle --mode 1-3).
  const choices =
    p.choices ??
    (p.type === "int" && p.min !== null && p.max !== null && p.max - p.min <= 5
      ? range(p.min, p.max)
      : null);
  const number = !choices && (p.type === "int" || p.type === "float");
  const title = (
    <span
      className={cn(
        "flex items-center gap-2 font-semibold",
        props.disabled && "text-muted-foreground",
      )}
    >
      {label}
      {number && (
        <span className="text-xs font-normal text-muted-foreground">
          {limitsText(p)}
        </span>
      )}
    </span>
  );
  if (p.type === "str" && !p.choices)
    return (
      <label className="grid gap-1" title={p.flag}>
        {title}
        <NamesInput {...props} label={label} />
        {help}
      </label>
    );
  return (
    <label className="grid gap-1" title={p.flag}>
      {title}
      {choices ? (
        <>
          <Select
            className="w-fit"
            value={String(props.value)}
            disabled={props.disabled}
            onChange={(e) =>
              props.onChange(
                p.type === "int" ? Number(e.target.value) : e.target.value,
              )
            }
          >
            {choices.map((c) => (
              <option key={String(c)} value={String(c)}>
                {p.choice_labels[String(c)]
                  ? `${c}: ${p.choice_labels[String(c)]}`
                  : String(c)}
              </option>
            ))}
          </Select>
          {/* The menu already says what each value means. */}
          {Object.keys(p.choice_labels).length === 0 && help}
        </>
      ) : (
        <NumberField
          limits={{
            kind: p.type === "int" ? "int" : "float",
            min: p.min,
            max: p.max,
          }}
          value={props.value as number | null}
          disabled={props.disabled}
          steps={p.steps}
          increment={p.increment}
          className="w-28"
          aria-label={label}
          onChange={props.onChange}
        >
          {help}
        </NumberField>
      )}
    </label>
  );
}

/** Names typed separated by spaces (a list), or one text; set when the field is left or Enter. */
function NamesInput(props: {
  label: string;
  param: FixParam;
  value: unknown;
  disabled: boolean;
  onChange: (value: unknown) => void;
}) {
  const { param: p } = props;
  const shown = Array.isArray(props.value)
    ? props.value.join(" ")
    : props.value == null
      ? ""
      : String(props.value);
  const [text, setText] = useState(shown);
  useEffect(() => {
    setText(shown);
  }, [shown]);
  const commit = () => {
    if (text.trim() === shown) return;
    const words = text.split(/\s+/).filter(Boolean);
    props.onChange(
      p.multiple ? (words.length ? words : null) : text.trim() || null,
    );
  };
  return (
    <Input
      className="w-full max-w-md font-mono text-xs"
      value={text}
      disabled={props.disabled}
      placeholder={p.multiple ? "*.alt01 a.ss02" : ""}
      aria-label={props.label}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setText(shown);
      }}
    />
  );
}

const range = (min: number, max: number) =>
  Array.from({ length: max - min + 1 }, (_, i) => min + i);

/** The focused fix: what it does, and what the check found in each font. */
function FixPanel(props: { fix: Fix; state: FixState; folder: Folder }) {
  const { fix, state, folder } = props;
  const [width, setWidth] = usePanelWidth("fontthings.fix.panel");
  const results = folder.fonts.map((f) => ({
    font: f,
    result: state.results?.[String(f.id)]?.[fix.id],
  }));
  const shown = results.filter(
    (r) =>
      r.result && (r.result.status === "needed" || r.result.status === "error"),
  );
  const ok = results.filter((r) => r.result?.status === "ok").length;
  const na = results.filter((r) => r.result?.status === "n/a");
  const params = fix.params.filter(
    (p) => state.params[fix.id]?.[p.name] !== p.default,
  );
  const command = [
    "ftcli fix",
    fix.name,
    ...params.map((p) =>
      p.type === "bool"
        ? p.flag
        : `${p.flag} ${state.params[fix.id]?.[p.name]}`,
    ),
    "FOLDER",
  ].join(" ");
  return (
    // No more than half of the window, whatever the width asked for.
    <aside
      className="relative max-w-[50%] shrink-0 border-l"
      style={{ width }}
      aria-label="Fix details"
    >
      <PanelResizer width={width} onResize={setWidth} />
      <div className="h-full overflow-y-auto px-5 py-4">
        <h2 className="text-base font-semibold">{fix.title}</h2>
        <p className="mt-1 select-text">{fix.description[0]}</p>
        <div className="mt-1 grid gap-1.5 text-muted-foreground select-text">
          {fix.description.slice(1).map((d, i) =>
            d.startsWith("• ") ? (
              <p key={i} className="flex gap-1.5 pl-1">
                <span>•</span>
                <span>{d.slice(2)}</span>
              </p>
            ) : (
              <p
                key={i}
                className={cn(
                  /:$/.test(d) && "mt-1 font-medium text-foreground",
                )}
              >
                {d}
              </p>
            ),
          )}
        </div>
        {fix.params.map((p) => (
          <p
            key={p.name}
            className="mt-2 text-xs text-muted-foreground select-text"
          >
            <code className="font-mono">{p.flag}</code>: {p.help}
          </p>
        ))}
        {state.results && (
          <section className="mt-4">
            <h3 className="mb-1 text-xs font-semibold text-muted-foreground">
              Fonts
            </h3>
            {shown.map(({ font, result }) => (
              <FontResult key={font.id} file={font.file} result={result!} />
            ))}
            {ok > 0 && (
              <div className="flex items-center gap-2 border-b py-1.5 text-muted-foreground last:border-b-0">
                <CheckCircleIcon className="size-4 shrink-0 text-success" />{" "}
                {plural(ok, "font")}: nothing to fix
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

function FontResult({ file, result }: { file: string; result: FixResult }) {
  return (
    <div className="flex gap-2 border-b py-1.5">
      {result.status === "error" ? (
        <XCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
      ) : (
        <AlertIcon className="mt-0.5 size-4 shrink-0 text-attention" />
      )}
      <div className="min-w-0 flex-1 select-text">
        <div className="truncate" title={file}>
          {file}
        </div>
        {result.messages.map((m, i) => (
          <div
            key={i}
            className={cn(
              "text-xs break-words",
              result.status === "error"
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {m}
          </div>
        ))}
      </div>
    </div>
  );
}

function ReportBar({ report }: { report: FixReport }) {
  const parts = [
    `${report.saved} saved`,
    `${report.unchanged} unchanged`,
    report.failed ? `${report.failed} failed` : "",
    report.cancelled ? "stopped" : "",
  ].filter(Boolean);
  return (
    <details
      className={cn(
        "shrink-0 border-b px-4 py-2",
        report.failed ? "bg-danger-muted" : "bg-muted",
      )}
    >
      <summary className="cursor-default">
        <span className="font-medium">Fix applied:</span> {parts.join(" · ")}
      </summary>
      <div className="mt-2 max-h-48 overflow-auto">
        {report.fonts.map((f) => (
          <div key={f.file} className="flex gap-2 py-1">
            {f.status === "saved" ? (
              <CheckCircleIcon className="mt-0.5 size-4 shrink-0 text-primary" />
            ) : f.status === "failed" ? (
              <XCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
            ) : (
              <DashIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <div className="min-w-0 flex-1 select-text">
              <span>{f.file}</span>{" "}
              <span className="text-xs text-muted-foreground">{f.status}</span>
              {f.status === "saved" && (
                <div className="truncate font-mono text-xs text-muted-foreground">
                  {f.out_file}
                </div>
              )}
              {f.messages.map((m, i) => (
                <div key={i} className="text-xs text-muted-foreground">
                  {m}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}

const joinPath = (folder: string, name: string) =>
  folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name;

/** Where the fixed fonts go: over the originals or as copies in a folder. */
function ApplyDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folder: Folder;
  fixes: Fix[];
  fontCount: number;
  onApply: (outputDir: string | null, save: SaveChoices) => void;
  onError: (message: string) => void;
}) {
  const [copies, setCopies] = useState(false);
  const [outputDir, setOutputDir] = useState("");
  const [save, setSave] = useSaveChoices();
  useEffect(() => {
    if (props.open)
      setOutputDir((d) => d || joinPath(props.folder.path, "fixed"));
  }, [props.open, props.folder.path]);
  const browse = async () => {
    try {
      const picked = await api.pickOutputFolder();
      if (picked) setOutputDir(picked);
    } catch (e) {
      props.onError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Apply {plural(props.fixes.length, "fix", "fixes")} to{" "}
            {plural(props.fontCount, "font")}
          </DialogTitle>
          <DialogDescription>
            {props.fixes.map((f) => f.title).join(", ")}. Each font is fixed in
            the order of the list and saved once; a font that no fix changes is
            left as it is.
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
              props.onApply(copies ? outputDir.trim() : null, save)
            }
          >
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
