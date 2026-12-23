// The analyzer's two charts of one folder: rings around its size, and a tree map. Each child of the folder takes one of
// the palette's hues, and everything below it a paler or darker shade of the same.
import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { rings, treemap, type Slice, type UsageNode } from "../../lib/usage";
import { formatBytes } from "../monitor/model";

export const CHARTS = { rings: "Rings Chart", treemap: "Treemap Chart" };
export type ChartKind = keyof typeof CHARTS;

type Props = {
  root: UsageNode;
  hovered?: string;
  colorOf: (path: string) => string;
  onHover: (node: UsageNode | null) => void;
  onPick: (node: UsageNode) => void;
  onMenu: (event: MouseEvent, node: UsageNode) => void;
};

const DEPTH = 4;
const HUES = ["#e01b24", "#ff7800", "#f6d32d", "#33d17a", "#3584e4", "#9141ac", "#986a44"];
const HOLE = 34;
const RING = 26;

export function colorsOf(root: UsageNode): Props["colorOf"] {
  return (path) => {
    const top = root.children.findIndex((child) => path === child.path || path.startsWith(`${child.path}/`));
    return HUES[Math.max(0, top) % HUES.length]!;
  };
}

function arc({ depth, start, end }: Slice) {
  const inner = HOLE + (depth - 1) * RING;
  const outer = inner + RING - 1.5;
  const stop = Math.min(end, start + 0.9999); // a full circle needs two distinct end points
  const at = (turn: number, radius: number) => {
    const angle = (turn - 0.25) * 2 * Math.PI;
    return `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`;
  };
  const large = stop - start > 0.5 ? 1 : 0;
  return `M${at(start, outer)}A${outer} ${outer} 0 ${large} 1 ${at(stop, outer)}L${at(stop, inner)}A${inner} ${inner} 0 ${large} 0 ${at(start, inner)}Z`;
}

const handlers = (node: UsageNode, { onHover, onPick, onMenu }: Props) => ({
  className: "cursor-pointer",
  onMouseEnter: () => onHover(node),
  onMouseLeave: () => onHover(null),
  onClick: () => onPick(node),
  onContextMenu: (event: MouseEvent) => onMenu(event, node),
});

export function RingsChart(props: Props) {
  const { root, hovered, colorOf } = props;
  const slices = useMemo(() => rings(root, DEPTH), [root]);
  return (
    <svg viewBox="-140 -140 280 280" className="size-full" role="img" aria-label="Folder sizes as rings">
      {slices.map((slice) => (
        <path
          key={slice.node.path}
          d={arc(slice)}
          fill={colorOf(slice.node.path)}
          opacity={hovered === slice.node.path ? 1 : 0.92 - slice.depth * 0.14}
          {...handlers(slice.node, props)}
        >
          <title>{`${slice.node.name}: ${formatBytes(slice.node.size)}`}</title>
        </path>
      ))}
      <text textAnchor="middle" y="4" className="pointer-events-none fill-fg text-[11px] font-bold">
        {formatBytes(root.size)}
      </text>
    </svg>
  );
}

export function TreemapChart(props: Props) {
  const { root, hovered, colorOf } = props;
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ w: entry!.contentRect.width, h: entry!.contentRect.height }),
    );
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);
  const tiles = useMemo(() => treemap(root, DEPTH, { x: 0, y: 0, ...size }), [root, size]);
  return (
    <div ref={frame} role="img" aria-label="Folder sizes as a tree map" className="relative size-full">
      {tiles.map((tile) => (
        <div
          key={tile.node.path}
          title={`${tile.node.name}: ${formatBytes(tile.node.size)}`}
          {...handlers(tile.node, props)}
          className="absolute cursor-pointer overflow-hidden rounded-[3px] border border-black/25 px-1 text-[11px] leading-[15px] text-black"
          style={{
            left: tile.x,
            top: tile.y,
            width: tile.w,
            height: tile.h,
            background: `color-mix(in srgb, ${colorOf(tile.node.path)} ${hovered === tile.node.path ? 100 : 85 - tile.depth * 13}%, white)`,
          }}
        >
          {tile.w > 34 && tile.h > 14 && <span className="block truncate">{tile.node.name}</span>}
        </div>
      ))}
    </div>
  );
}
