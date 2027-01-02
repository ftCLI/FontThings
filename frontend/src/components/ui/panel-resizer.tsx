import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** The widths of a side panel: the default one and the range it can be dragged in. */
export const PANEL = { width: 400, min: 300, max: 720 };
type Sizes = typeof PANEL;

/** The width of a side panel, remembered under `key`. */
export function usePanelWidth(key: string, sizes: Sizes = PANEL) {
  const [width, setWidth] = useState(
    () => Number(localStorage.getItem(key)) || sizes.width,
  );
  useEffect(() => {
    localStorage.setItem(key, String(width));
  }, [key, width]);
  return [width, setWidth] as const;
}

/**
 * The left edge of a side panel (the right one of a panel on the left, `right`): dragged to change its width; double click puts it back. The
 * panel is `relative` and keeps no more than half of the window (`max-w-[50%]`).
 */
export function PanelResizer(props: {
  width: number;
  onResize: (width: number) => void;
  /** The edge of a panel on the left of the page: its right one. */
  right?: boolean;
  sizes?: Sizes;
}) {
  const { right, sizes = PANEL } = props;
  const [dragging, setDragging] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={props.width}
      title="Drag to change the width · double-click to reset it"
      className={cn(
        "absolute inset-y-0 z-20 w-[5px] cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-[1px] after:w-[3px] hover:after:bg-primary",
        right ? "-right-[3px]" : "-left-[3px]",
        dragging && "after:bg-primary",
      )}
      onDoubleClick={() => props.onResize(sizes.width)}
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
            Math.min(
              sizes.max,
              Math.max(
                sizes.min,
                Math.round(from + (right ? ev.clientX - start : start - ev.clientX)),
              ),
            ),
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
