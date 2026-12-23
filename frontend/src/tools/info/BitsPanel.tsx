import { XIcon } from "@primer/octicons-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Radio } from "@/components/ui/radio";
import type { InfoColumn, InfoRow, InfoValue } from "@/lib/api";
import { cn } from "@/lib/utils";

type Bit = {
  bit: number;
  name: string;
  /** The column that sets it; none = only shown. */
  key?: string;
  /** Why it can't be set here. */
  why?: string;
};

const FS_SELECTION: Bit[] = [
  { bit: 0, name: "Italic", key: "os2.italic" },
  { bit: 1, name: "Underscore", key: "os2.underscore" },
  { bit: 2, name: "Negative", key: "os2.negative" },
  { bit: 3, name: "Outlined", key: "os2.outlined" },
  { bit: 4, name: "Strikeout", key: "os2.strikeout" },
  { bit: 5, name: "Bold", key: "os2.bold" },
  { bit: 6, name: "Regular", key: "os2.regular", why: "" },
  { bit: 7, name: "Use typo metrics", key: "os2.typo-metrics" },
  { bit: 8, name: "WWS consistent", key: "os2.wws" },
  { bit: 9, name: "Oblique", key: "os2.oblique" },
];
const MAC_STYLE: Bit[] = [
  { bit: 0, name: "Bold", key: "head.bold" },
  { bit: 1, name: "Italic", key: "head.italic" },
  { bit: 2, name: "Underline", key: "head.underscore" },
  { bit: 3, name: "Outline", key: "head.outline" },
  { bit: 4, name: "Shadow", why: "No command sets it" },
  { bit: 5, name: "Condensed", why: "No command sets it" },
  { bit: 6, name: "Extended", why: "No command sets it" },
];
const FS_TYPE_FLAGS: Bit[] = [
  { bit: 8, name: "No subsetting", key: "os2.no-subsetting" },
  { bit: 9, name: "Bitmap embedding only", key: "os2.bitmap-only" },
];
const EMBEDDING: [number, string, string][] = [
  [0, "Installable", "no bit"],
  [2, "Restricted license", "bit 1"],
  [4, "Preview & print", "bit 2"],
  [8, "Editable", "bit 3"],
];
const HEAD_FLAGS: [number, string][] = [
  [0, "Baseline at y = 0"],
  [1, "Left sidebearing at x = 0"],
  [2, "Instructions depend on point size"],
  [3, "Integer scaling"],
  [4, "Instructions may alter advance width"],
  [11, "Lossless font data (compressed)"],
  [12, "Converted font"],
  [13, "Optimized for ClearType"],
  [14, "Last resort font"],
];

const num = (v: InfoValue | undefined) => (typeof v === "number" ? v : null);
const on = (v: number | null, bit: number) =>
  v === null ? null : Boolean((v >> bit) & 1);

/** The sections of the panel with bits: the style (fsSelection, macStyle), the embedding (fsType), the technical values (head flags). */
export type BitsTopic = "style" | "embedding" | "technical";

/** The value as 16 binary digits in groups of four, the digits that change on writing in blue. */
function BinaryValue(props: { now: number | null; after: number | null }) {
  const { now, after } = props;
  if (after === null) return <span className="text-muted-foreground">—</span>;
  const digits = Array.from({ length: 16 }, (_, i) => 15 - i);
  const changed = now === null ? 0 : now ^ after;
  const n = digits.filter((b) => (changed >> b) & 1).length;
  return (
    <div className="flex items-center justify-between gap-3 border-t bg-muted px-3 py-2 text-xs">
      <span
        className="font-mono tracking-wide tabular-nums"
        title="Bit 15 on the left, bit 0 on the right"
      >
        {digits.map((b) => (
          <span
            key={b}
            className={cn(
              (changed >> b) & 1
                ? "font-semibold text-accent-text underline underline-offset-2"
                : "text-muted-foreground",
              b % 4 === 0 && b > 0 && "mr-1.5",
            )}
          >
            {(after >> b) & 1}
          </span>
        ))}
      </span>
      <span className="shrink-0 text-muted-foreground">
        {n ? (
          <>
            {n} bit{n === 1 ? "" : "s"} change ·{" "}
            <span className="font-mono">
              0x{after.toString(16).toUpperCase().padStart(4, "0")}
            </span>
          </>
        ) : (
          <span className="font-mono">
            0x{after.toString(16).toUpperCase().padStart(4, "0")}
          </span>
        )}
      </span>
    </div>
  );
}

/** A Primer Box: a grey header with the title and the field, the rows, the value at the bottom. */
function Box(props: {
  title: string;
  field: string;
  children: React.ReactNode;
  now: number | null;
  after: number | null;
  note?: string;
}) {
  return (
    <section className="overflow-hidden rounded-md border">
      <header className="flex h-9 items-center justify-between gap-3 border-b bg-muted px-3">
        <h3 className="font-semibold">{props.title}</h3>
        <code className="font-mono text-xs text-muted-foreground">
          {props.field}
        </code>
      </header>
      <div className="py-1">{props.children}</div>
      {props.note && (
        <p className="px-3 pb-2 text-xs text-muted-foreground">{props.note}</p>
      )}
      <BinaryValue now={props.now} after={props.after} />
    </section>
  );
}

/** A bit as a check box: its name, its number on the right. */
function BitRow(props: {
  bit: number;
  name: string;
  state: boolean | "indeterminate" | null;
  changed: boolean;
  disabled?: boolean;
  why?: string;
  onChange?: (on: boolean) => void;
}) {
  return (
    <label
      className={cn(
        "flex h-8 items-center gap-2 px-3",
        props.disabled ? "cursor-default" : "cursor-pointer hover:bg-accent",
      )}
      title={props.why || undefined}
    >
      <Checkbox
        checked={props.state ?? false}
        disabled={props.disabled || props.state === null}
        onCheckedChange={(v) => props.onChange?.(v === true)}
      />
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          props.disabled && "text-muted-foreground",
          props.changed && "font-semibold text-accent-text",
        )}
      >
        {props.name}
      </span>
      <span className="font-mono text-xs text-muted-foreground tabular-nums">
        bit {props.bit}
      </span>
    </label>
  );
}

/**
 * The bits of the font in focus: every bit of the field, the ones that can be set as check boxes,
 * the others greyed with the reason. An edit goes to the selected fonts when the font is one of them.
 */
export function BitsPanel(props: {
  /** The section of the panel they are opened from: only its own fields are shown. */
  topic: BitsTopic;
  row: InfoRow | null;
  /** The selected fonts that the edits go to (the font in focus among them), else just the font. */
  targets: InfoRow[];
  columns: InfoColumn[];
  disabled: boolean;
  onSet: (row: InfoRow, column: InfoColumn, value: InfoValue) => void;
  onClose: () => void;
}) {
  const { row, targets } = props;
  const column = (key: string) => props.columns.find((c) => c.key === key);
  const afterOf = (r: InfoRow, key: string) =>
    r.after ? r.after[key] : r.values[key];
  const stateOf = (
    field: string,
    bit: number,
  ): boolean | "indeterminate" | null => {
    const states = targets.map((r) => on(num(afterOf(r, field)), bit));
    if (states.some((s) => s === null)) return null;
    return states.every((s) => s === states[0])
      ? (states[0] as boolean)
      : "indeterminate";
  };
  const changedBit = (field: string, bit: number) =>
    row
      ? on(num(row.values[field]), bit) !== on(num(afterOf(row, field)), bit)
      : false;
  const set = (key: string | undefined, value: boolean) => {
    const c = key && column(key);
    if (row && c) props.onSet(row, c, value);
  };
  const bits = (field: string, list: Bit[]) =>
    list.map((b) => (
      <BitRow
        key={b.bit}
        bit={b.bit}
        name={b.name}
        state={stateOf(field, b.bit)}
        changed={changedBit(field, b.bit)}
        disabled={
          props.disabled ||
          !b.key ||
          (b.bit === 6 &&
            field === "os2.fs-selection-bits" &&
            stateOf(field, 6) === true)
        }
        why={
          b.why ??
          (b.bit === 6
            ? "Turned on by clearing Bold and Italic; it can't be cleared by itself"
            : undefined)
        }
        onChange={(v) => set(b.key, v)}
      />
    ));

  const embedding = row ? num(afterOf(row, "os2.fs-type-bits")) : null;
  const level = embedding === null ? null : embedding & 0x0e;
  return (
    <aside
      className="flex min-h-0 flex-1 flex-col"
      aria-label="Bits"
    >
      <div className="flex shrink-0 items-start gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{row ? row.file : "Bits"}</h2>
          <p className="text-xs text-muted-foreground">
            {!row
              ? "Click a font to see its bits."
              : targets.length > 1
                ? `Edits go to the ${targets.length} selected fonts; a dash = the fonts differ.`
                : "Edits go to this font. Click the check box of other fonts to edit them together."}
          </p>
        </div>
        <button
          className="-mr-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={props.onClose}
          aria-label="Close"
        >
          <XIcon />
        </button>
      </div>
      {row && (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {props.topic === "style" && (
            <>
              <Box
                title="Style flags"
                field="OS/2.fsSelection"
                now={num(row.values["os2.fs-selection-bits"])}
                after={num(afterOf(row, "os2.fs-selection-bits"))}
                note="Bits 10-15 are reserved: they are kept as they are. Italic, Bold, Regular, Underscore and Outlined set head.macStyle too. Underscore to Strikeout are legacy styles that today's applications ignore."
              >
                {bits("os2.fs-selection-bits", FS_SELECTION)}
              </Box>
              <Box
                title="Style flags"
                field="head.macStyle"
                now={num(row.values["head.mac-style-bits"])}
                after={num(afterOf(row, "head.mac-style-bits"))}
                note="Bold, Italic, Underline and Outline set OS/2.fsSelection too. Bits 7-15 are reserved: they are kept as they are."
              >
                {bits("head.mac-style-bits", MAC_STYLE)}
              </Box>
            </>
          )}
          {props.topic === "embedding" && (
            <Box
              title="Embedding"
              field="OS/2.fsType"
              now={num(row.values["os2.fs-type-bits"])}
              after={num(afterOf(row, "os2.fs-type-bits"))}
            >
              <div role="radiogroup" aria-label="Embedding" className="pb-1">
                {EMBEDDING.map(([value, name, bit]) => (
                  <label
                    key={value}
                    className="flex h-8 cursor-pointer items-center gap-2 px-3 hover:bg-accent"
                  >
                    <Radio
                      name="embedding"
                      checked={level === value}
                      disabled={props.disabled}
                      onChange={() =>
                        row &&
                        column("os2.embedding") &&
                        props.onSet(row, column("os2.embedding")!, value)
                      }
                    />
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {bit}
                    </span>
                  </label>
                ))}
              </div>
              <div className="border-t pt-1">
                {bits("os2.fs-type-bits", FS_TYPE_FLAGS)}
              </div>
            </Box>
          )}
          {props.topic === "technical" && (
            <Box
              title="Flags"
              field="head.flags"
              now={num(row.values["head.flags-bits"])}
              after={num(afterOf(row, "head.flags-bits"))}
              note="Only shown: no command sets them."
            >
              {HEAD_FLAGS.map(([bit, name]) => (
                <BitRow
                  key={bit}
                  bit={bit}
                  name={name}
                  state={stateOf("head.flags-bits", bit)}
                  changed={false}
                  disabled
                />
              ))}
            </Box>
          )}
        </div>
      )}
    </aside>
  );
}
