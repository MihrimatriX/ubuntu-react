// Calc's grid: only the cells in view are drawn. It turns pointer presses into cells, columns and rows and leaves what
// they mean to Calc.tsx.
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import {
  cellName,
  CellError,
  colName,
  COLS,
  display,
  ROWS,
  styleOf,
  type Area,
  type CellStyle,
  type Pos,
  type Sheet,
  type Value,
} from "../../lib/sheet";

const ROW = 22;
const DEFAULT_WIDTH = 86;
const HEAD = { width: 46, height: 22 };
/** Colors of the areas a formula uses, in the order they appear in it. */
const REF_COLORS = ["#2a6099", "#c9211e", "#00a933", "#8d1d75", "#ea7500", "#158466"];

let ruler: CanvasRenderingContext2D | null = null;
/** Pixels the text takes in a cell at 100 %. */
export function textWidth(text: string, style: CellStyle): number {
  ruler ??= document.createElement("canvas").getContext("2d")!;
  ruler.font = `${style.italic ? "italic " : ""}${style.bold ? "bold " : ""}13px "Liberation Sans", Arial, sans-serif`;
  return ruler.measureText(text).width;
}

export type GridPress = { kind: "cell" | "column" | "row" | "all"; pos: Pos; extend: boolean };
type Props = {
  sheet: Sheet;
  valueAt: (pos: Pos) => Value;
  cursor: Pos;
  selection: Area;
  /** The area on the clipboard, with a dashed frame. */
  copied: Area | null;
  /** Areas used by the formula that is being edited. */
  refs: Area[];
  zoom: number;
  editor: ReactNode;
  onPress: (press: GridPress, event: React.PointerEvent) => void;
  onDrag: (pos: Pos) => void;
  onRelease: () => void;
  onEdit: () => void;
  onMenu: (event: React.MouseEvent, press: GridPress) => void;
  /** `done` ends the drag, so that it becomes one undo step. */
  onWidth: (col: number, width: number | "optimal", done: boolean) => void;
  onFill: (to: Pos | "auto") => void;
};

export function Grid(props: Props) {
  const { sheet, valueAt, cursor, selection, copied, refs, zoom, editor } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, top: 0, width: 900, height: 500 });
  const [filling, setFilling] = useState<Pos | null>(null);
  const row = ROW * zoom;
  const head = { width: HEAD.width * zoom, height: HEAD.height * zoom };
  /** Where each column starts, in pixels on screen. */
  const starts = useMemo(() => {
    const all = [0];
    for (let col = 0; col < COLS; col++) all.push(all[col]! + (sheet.widths[col] ?? DEFAULT_WIDTH) * zoom);
    return all;
  }, [sheet.widths, zoom]);
  const colAt = (x: number) => {
    let [low, high] = [0, COLS - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle]! <= x) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const rowAt = (y: number) => Math.min(ROWS - 1, Math.max(0, Math.floor(y / row)));

  useEffect(() => {
    const element = scroller.current!;
    const measure = () =>
      setView({
        left: element.scrollLeft,
        top: element.scrollTop,
        width: element.clientWidth,
        height: element.clientHeight,
      });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, []);

  const reveal = useEffectEvent((pos: Pos) => {
    const element = scroller.current!;
    const inner = { width: element.clientWidth - head.width, height: element.clientHeight - head.height };
    const [left, right] = [starts[pos.col]!, starts[pos.col + 1]!];
    if (left < element.scrollLeft) element.scrollLeft = left;
    else if (right > element.scrollLeft + inner.width) element.scrollLeft = Math.min(left, right - inner.width);
    const top = pos.row * row;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top + row > element.scrollTop + inner.height) element.scrollTop = top + row - inner.height;
  });
  useEffect(() => reveal(cursor), [cursor]);

  const posAt = (event: { clientX: number; clientY: number }): Pos => {
    const box = scroller.current!.getBoundingClientRect();
    const element = scroller.current!;
    return {
      col: colAt(Math.max(0, event.clientX - box.left + element.scrollLeft - head.width)),
      row: rowAt(event.clientY - box.top + element.scrollTop - head.height),
    };
  };
  /** Follows the pointer until it is let go, scrolling along at the edges. */
  const track = (event: React.PointerEvent, move: (pos: Pos) => void, done: () => void) => {
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const onMove = (next: PointerEvent) => {
      const box = scroller.current!.getBoundingClientRect();
      if (next.clientY > box.bottom - 8) scroller.current!.scrollTop += row;
      else if (next.clientY < box.top + head.height) scroller.current!.scrollTop -= row;
      if (next.clientX > box.right - 8) scroller.current!.scrollLeft += 40;
      else if (next.clientX < box.left + head.width) scroller.current!.scrollLeft -= 40;
      move(posAt(next));
    };
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      done();
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };
  const press = (kind: "cell" | "column" | "row") => (event: React.PointerEvent) => {
    if (event.button) return;
    const pos = posAt(event);
    props.onPress({ kind, pos, extend: event.shiftKey }, event);
    if (event.defaultPrevented && kind !== "cell") return;
    const wide = { cell: (at: Pos) => at, column: (at: Pos) => ({ row: 0, col: at.col }), row: (at: Pos) => ({ row: at.row, col: 0 }) }[kind]; // prettier-ignore
    track(event, (at) => props.onDrag(wide(at)), props.onRelease);
  };
  const resizeColumn = (event: React.PointerEvent, col: number) => {
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const from = event.clientX;
    const width = sheet.widths[col] ?? DEFAULT_WIDTH;
    target.setPointerCapture(event.pointerId);
    const widthAt = (next: PointerEvent) => Math.round(Math.max(12, width + (next.clientX - from) / zoom));
    const onMove = (next: PointerEvent) => props.onWidth(col, widthAt(next), false);
    const onUp = (next: PointerEvent) => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      if (next.clientX !== from) props.onWidth(col, widthAt(next), true);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
  };
  /** The fill handle goes down or to the side, whichever is further. */
  const fillTarget = (pos: Pos): Pos => {
    const down = Math.max(pos.row - selection.bottom, selection.top - pos.row, 0);
    const aside = Math.max(pos.col - selection.right, selection.left - pos.col, 0);
    return down >= aside ? { row: pos.row, col: cursor.col } : { row: cursor.row, col: pos.col };
  };
  const fill = (event: React.PointerEvent) => {
    event.stopPropagation();
    let target: Pos | null = null;
    track(
      event,
      (pos) => setFilling((target = fillTarget(pos))),
      () => {
        setFilling(null);
        if (target) props.onFill(target);
      },
    );
  };

  const first = { row: rowAt(view.top), col: colAt(view.left) };
  const last = { row: rowAt(view.top + view.height), col: colAt(view.left + view.width) };
  // Text of a cell left of the view may reach into it.
  const from = Math.max(0, first.col - 3);
  const columns = Array.from({ length: last.col - from + 1 }, (_, index) => from + index);
  const rows = Array.from({ length: last.row - first.row + 1 }, (_, index) => first.row + index);
  const boxOf = (area: Area) => {
    const bottom = Math.min(area.bottom, ROWS - 1);
    return { left: starts[area.left]!, top: area.top * row, width: starts[area.right + 1]! - starts[area.left]!, height: (bottom - area.top + 1) * row }; // prettier-ignore
  };
  const selected = (index: number, axis: "col" | "row") =>
    axis === "col"
      ? index >= selection.left && index <= selection.right
      : index >= selection.top && index <= selection.bottom;
  const headClass = (on: boolean) =>
    `absolute grid place-items-center border-b border-r border-line text-xs ${on ? "bg-accent/25 font-bold" : "bg-window text-fg-dim"}`;
  const single = selection.top === selection.bottom && selection.left === selection.right;
  const fillArea = filling && {
    top: Math.min(selection.top, filling.row),
    left: Math.min(selection.left, filling.col),
    bottom: Math.max(selection.bottom, filling.row),
    right: Math.max(selection.right, filling.col),
  };

  return (
    <div
      ref={scroller}
      role="grid"
      aria-label={sheet.name}
      aria-rowcount={ROWS}
      aria-colcount={COLS}
      className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-view"
    >
      <div style={{ width: head.width + starts[COLS]!, height: head.height + ROWS * row, fontSize: 13 * zoom }}>
        <div className="sticky top-0 z-20" style={{ height: head.height }}>
          <button
            aria-label="Select All"
            className="sticky left-0 z-10 block border-b border-r border-line bg-window"
            style={{ width: head.width, height: head.height }}
            onPointerDown={(event) => {
              props.onPress({ kind: "all", pos: { row: 0, col: 0 }, extend: false }, event);
            }}
          />
          {columns.map((col) => (
            <div
              key={col}
              role="columnheader"
              className={headClass(selected(col, "col"))}
              style={{ left: head.width + starts[col]!, top: 0, width: starts[col + 1]! - starts[col]!, height: head.height, clipPath: `inset(0 0 0 ${Math.max(0, view.left - starts[col]!)}px)` }} // prettier-ignore
              onPointerDown={press("column")}
              onContextMenu={(event) => props.onMenu(event, { kind: "column", pos: { row: 0, col }, extend: false })}
            >
              {colName(col)}
              <i
                className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize"
                onPointerDown={(event) => resizeColumn(event, col)}
                onDoubleClick={() => props.onWidth(col, "optimal", true)}
              />
            </div>
          ))}
        </div>
        <div className="sticky left-0 z-10" style={{ width: head.width, height: 0 }}>
          {rows.map((index) => (
            <div
              key={index}
              role="rowheader"
              className={headClass(selected(index, "row"))}
              style={{ left: 0, top: index * row, width: head.width, height: row }}
              onPointerDown={press("row")}
              onContextMenu={(event) =>
                props.onMenu(event, { kind: "row", pos: { row: index, col: 0 }, extend: false })
              }
            >
              {index + 1}
            </div>
          ))}
        </div>
        <div
          className="relative cursor-cell"
          style={{ marginLeft: head.width, width: starts[COLS], height: ROWS * row }}
          onPointerDown={press("cell")}
          onDoubleClick={props.onEdit}
          onContextMenu={(event) => props.onMenu(event, { kind: "cell", pos: posAt(event), extend: false })}
        >
          {rows.map((index) =>
            columns.map((col) => (
              <GridCell
                key={`${index}.${col}`}
                sheet={sheet}
                pos={{ row: index, col }}
                valueAt={valueAt}
                left={starts[col]!}
                top={index * row}
                width={starts[col + 1]! - starts[col]!}
                height={row}
                zoom={zoom}
              />
            )),
          )}
          {!single && (
            <div
              className="pointer-events-none absolute z-[2] bg-accent/15 ring-1 ring-inset ring-accent"
              style={boxOf(selection)}
            />
          )}
          {refs.map((area, index) => (
            <div
              key={index}
              className="pointer-events-none absolute z-[2]"
              style={{ ...boxOf(area), boxShadow: `inset 0 0 0 2px ${REF_COLORS[index % REF_COLORS.length]}`, background: `${REF_COLORS[index % REF_COLORS.length]}1a` }} // prettier-ignore
            />
          ))}
          {copied && (
            <div
              className="pointer-events-none absolute z-[2] border-2 border-dashed border-accent"
              style={boxOf(copied)}
            />
          )}
          {fillArea && (
            <div
              className="pointer-events-none absolute z-[2] border border-dashed border-fg"
              style={boxOf(fillArea)}
            />
          )}
          <div
            aria-label={cellName(cursor)}
            className="pointer-events-none absolute z-[3] ring-2 ring-inset ring-accent"
            style={boxOf({ top: cursor.row, left: cursor.col, bottom: cursor.row, right: cursor.col })}
          />
          <i
            aria-label="Fill handle"
            className="absolute z-[3] size-[7px] cursor-crosshair border border-view bg-accent"
            style={{
              left: starts[selection.right + 1]! - 4,
              top: (Math.min(ROWS - 1, selection.bottom) + 1) * row - 4,
            }}
            onPointerDown={fill}
            onDoubleClick={(event) => {
              event.stopPropagation();
              props.onFill("auto");
            }}
          />
          {editor && (
            <div
              className="absolute z-[4]"
              style={{
                left: starts[cursor.col]!,
                top: cursor.row * row,
                minWidth: starts[cursor.col + 1]! - starts[cursor.col]!,
                height: row,
              }}
            >
              {" "}
              {/* prettier-ignore */}
              {editor}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function GridCell({
  sheet,
  pos,
  valueAt,
  left,
  top,
  width,
  height,
  zoom,
}: {
  sheet: Sheet;
  pos: Pos;
  valueAt: (pos: Pos) => Value;
  left: number;
  top: number;
  width: number;
  height: number;
  zoom: number;
}) {
  // prettier-ignore
  const cell = sheet.cells[cellName(pos)];
  const frame = { left, top, width, height };
  if (!cell) return <div className="absolute border-b border-r border-line/60" style={frame} />;
  const style = styleOf(cell);
  const value = valueAt(pos);
  const isText = typeof value === "string";
  const shown = display(value, style);
  const align =
    style.align ?? (isText ? "left" : value instanceof CellError || typeof value === "boolean" ? "center" : "right");
  // Numbers that do not fit show as ###; text runs on over empty neighbors.
  const tooWide = !isText && textWidth(shown, style) * zoom > width - 4;
  const free = isText && align === "left" && !sheet.cells[cellName({ ...pos, col: pos.col + 1 })]?.raw;
  return (
    <div
      role="gridcell"
      data-cell={cellName(pos)}
      className={`absolute flex items-center whitespace-pre border-b border-r px-[3px] ${style.border ? "z-[1] border-fg shadow-[-1px_-1px_0_var(--fg)]" : "border-line/60"} ${free ? "z-[1] overflow-visible" : "overflow-hidden"}`}
      style={{
        ...frame,
        justifyContent: { left: "flex-start", center: "center", right: "flex-end" }[align],
        fontFamily: "'Liberation Sans', Arial, sans-serif",
        fontWeight: style.bold ? 700 : 400,
        fontStyle: style.italic ? "italic" : undefined,
        textDecoration: style.underline ? "underline" : undefined,
        color: style.color ?? (style.background ? "#000" : undefined),
        background: style.background,
      }}
    >
      {tooWide ? "###" : shown}
    </div>
  );
}
