import {
  useEffect,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ArrowDownIcon, ArrowUpIcon } from "@primer/octicons-react";
import { cn } from "@/lib/utils";

/**
 * The header of a table as Primer's DataTable: grey, semibold, muted titles, the sorted column in
 * the default color, its arrow shown on hover. As in GitHub Projects' table view, a line parts
 * the column titles, and dragging it changes the width of the column (a double click goes back to
 * the width it had at first). A title can have a menu (sort, hide, move), opened by its button or
 * by a right click.
 */

/** The widths of the columns, by id, remembered under `storageKey`. */
export function useColumnWidths(
  storageKey: string,
  defaults: Record<string, number>,
) {
  const [widths, setWidths] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Record<
        string,
        number
      >;
    } catch {
      return {};
    }
  });
  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(widths));
  }, [storageKey, widths]);
  const width = (id: string) => widths[id] ?? defaults[id];
  return {
    width,
    /** What HeaderCell's `resize` needs for the column `id`. */
    resize: (id: string, min = 48): Resize => ({
      width: width(id),
      min,
      onResize: (w: number) => setWidths((s) => ({ ...s, [id]: w })),
      onReset: () =>
        setWidths((s) => {
          const next = { ...s };
          delete next[id];
          return next;
        }),
    }),
  };
}

/**
 * The CSS grid columns: their widths in pixels, the one marked `fill` taking the rest of the
 * width (at least its own width); without one, an empty column takes it.
 */
export function gridColumns(
  columns: (number | { width: number; fill: true })[],
) {
  const tracks = columns.map((c) =>
    typeof c === "number" ? `${c}px` : `minmax(${c.width}px,1fr)`,
  );
  return columns.some((c) => typeof c !== "number")
    ? tracks.join(" ")
    : `${tracks.join(" ")} minmax(0,1fr)`;
}

const lineClass = {
  right: "border-r",
  left: "border-l",
  both: "border-x",
  none: "",
};

type Resize = {
  width: number;
  min: number;
  onResize: (width: number) => void;
  onReset: () => void;
};

/** The classes of a header row: put them on the grid that holds the HeaderCells. */
export const headerRowClass =
  "h-9 border-b bg-muted font-semibold text-muted-foreground";

/** A column title, with the line on its right. */
export function HeaderCell(props: {
  children?: ReactNode;
  className?: string;
  /** Numbers: the title on the right, as the values. */
  align?: "end" | "center";
  title?: string;
  /** The column is sorted by this: up, down, or not sorted (false). Without onSort it can't be sorted. */
  sorted?: "asc" | "desc" | false;
  onSort?: () => void;
  /** The line can be dragged. */
  resize?: Resize;
  /**
   * Where the line goes: on the right (default), none (the last column, or a column of
   * checkboxes), or on the left, where the lines of the rows are on the left of their cells.
   */
  line?: "right" | "left" | "both" | "none";
  /** The button of the menu of the column: it lies over the end of the title, so put it there (`absolute`). */
  menu?: ReactNode;
  /** A right click on the title: for the same menu. */
  onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void;
}) {
  const Arrow = props.sorted === "desc" ? ArrowDownIcon : ArrowUpIcon;
  const align =
    props.align === "end"
      ? "justify-end text-right"
      : props.align === "center"
        ? "justify-center"
        : "justify-start";
  return (
    <div
      role="columnheader"
      aria-sort={
        props.sorted === "asc"
          ? "ascending"
          : props.sorted === "desc"
            ? "descending"
            : undefined
      }
      title={props.title}
      onContextMenu={props.onContextMenu}
      className={cn(
        "group/th relative flex h-full min-w-0 items-center px-3",
        lineClass[props.line ?? "right"],
        align,
        props.className,
      )}
    >
      {props.onSort ? (
        // The whole cell sorts, as in Primer's DataTable: the button fills it (its padding
        // takes the place of the cell's).
        <button
          onClick={props.onSort}
          className={cn(
            "-mx-3 flex h-full min-w-0 flex-1 items-center gap-1 rounded-sm px-3 -outline-offset-2 hover:text-foreground",
            props.align === "end" && "flex-row-reverse",
            props.align === "center" && "justify-center",
            props.sorted && "text-foreground",
          )}
        >
          <span className="truncate">{props.children}</span>
          <Arrow
            className={cn(
              "size-3.5 shrink-0",
              !props.sorted && "hidden group-hover/th:block",
            )}
          />
        </button>
      ) : (
        <span className="min-w-0 truncate">{props.children}</span>
      )}
      {props.menu}
      {props.resize && <ColumnResizer {...props.resize} />}
    </div>
  );
}

/** The line on the right of a column title, dragged to change the width of the column. */
function ColumnResizer(props: Resize) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={props.width}
      title="Drag to change the width · double-click to reset it"
      className={cn(
        "absolute inset-y-0 -right-[3px] z-10 w-[5px] cursor-col-resize touch-none",
        "after:absolute after:inset-y-0 after:left-[1px] after:w-[3px] hover:after:bg-primary",
        dragging && "after:bg-primary",
      )}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={props.onReset}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const handle = e.currentTarget;
        const start = e.clientX;
        const from = handle.parentElement!.getBoundingClientRect().width;
        handle.setPointerCapture(e.pointerId);
        setDragging(true);
        document.body.style.cursor = "col-resize";
        const move = (ev: PointerEvent) =>
          props.onResize(
            Math.max(props.min, Math.round(from + ev.clientX - start)),
          );
        const end = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", end);
          handle.removeEventListener("pointercancel", end);
          setDragging(false);
          document.body.style.cursor = "";
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", end);
        handle.addEventListener("pointercancel", end);
      }}
    />
  );
}
