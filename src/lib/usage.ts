// Folder sizes for the Disk Usage Analyzer and `du`: a size tree over the VFS and the ring-chart geometry.
import { basename, list, type Fs } from "../os/fs";

export type UsageNode = { path: string; name: string; size: number; items: number; children: UsageNode[] };

const BLOCK = 4096; // an empty directory's own size, as on ext4

/** Sizes of `path` and everything below it; children are sorted largest first. */
export function usageTree(fs: Fs, path: string): UsageNode {
  const node = fs[path]!;
  if (node.type === "file") return { path, name: basename(path), size: node.size, items: 1, children: [] };
  const children = list(fs, path)
    .map((name) => usageTree(fs, path === "/" ? `/${name}` : `${path}/${name}`))
    .sort((a, b) => b.size - a.size);
  return {
    path,
    name: basename(path),
    size: children.reduce((total, child) => total + child.size, BLOCK),
    items: children.reduce((total, child) => total + child.items, 1),
    children,
  };
}

export type Slice = { node: UsageNode; depth: number; start: number; end: number };

/** Ring-chart slices (angles in turns, 0…1) for `depth` levels below the root; slivers under `min` are dropped. */
export function rings(root: UsageNode, depth: number, min = 0.004): Slice[] {
  const slices: Slice[] = [];
  const visit = (node: UsageNode, level: number, start: number, span: number) => {
    let at = start;
    for (const child of node.children) {
      const size = (child.size / node.size) * span;
      if (size >= min) {
        slices.push({ node: child, depth: level, start: at, end: at + size });
        if (level < depth) visit(child, level + 1, at, size);
      }
      at += size;
    }
  };
  visit(root, 1, 0, 1);
  return slices;
}

export type Box = { x: number; y: number; w: number; h: number };
export type Tile = Box & { node: UsageNode; depth: number };

/** Lays `nodes` (largest first) out in `box` as squarish rectangles whose areas follow their sizes. */
function squarify(nodes: UsageNode[], box: Box): (Box & { node: UsageNode })[] {
  const placed: (Box & { node: UsageNode })[] = [];
  const area = box.w * box.h;
  const total = nodes.reduce((sum, node) => sum + node.size, 0);
  let { x, y, w, h } = box;
  const worst = (sizes: number[], side: number) => {
    const sum = sizes.reduce((a, b) => a + b, 0);
    return Math.max((side ** 2 * sizes[0]!) / sum ** 2, sum ** 2 / (side ** 2 * sizes.at(-1)!));
  };
  for (let index = 0; index < nodes.length;) {
    const side = Math.min(w, h);
    const strip: number[] = [];
    // Another tile joins the strip as long as that does not make its tiles more elongated.
    for (let next = index; next < nodes.length; next++) {
      const size = (nodes[next]!.size / total) * area;
      if (strip.length && worst([...strip, size], side) > worst(strip, side)) break;
      strip.push(size);
    }
    const thickness = strip.reduce((a, b) => a + b, 0) / side;
    let at = 0;
    for (const size of strip) {
      const length = size / thickness;
      const node = nodes[index++]!;
      if (w >= h) placed.push({ node, x, y: y + at, w: thickness, h: length });
      else placed.push({ node, x: x + at, y, w: length, h: thickness });
      at += length;
    }
    if (w >= h) [x, w] = [x + thickness, w - thickness];
    else [y, h] = [y + thickness, h - thickness];
  }
  return placed;
}

/** Tree-map tiles for `depth` levels below the root, parents before their children; `label` is the room for a name. */
export function treemap(root: UsageNode, depth: number, box: Box, label = 16, gap = 3): Tile[] {
  const tiles: Tile[] = [];
  const visit = (node: UsageNode, level: number, room: Box) => {
    if (level > depth || room.w < 12 || room.h < 12) return;
    for (const { node: child, ...tile } of squarify(
      node.children.filter(({ size }) => size > 0),
      room,
    )) {
      tiles.push({ ...tile, node: child, depth: level });
      visit(child, level + 1, {
        x: tile.x + gap,
        y: tile.y + label,
        w: tile.w - gap * 2,
        h: tile.h - label - gap,
      });
    }
  };
  visit(root, 1, box);
  return tiles;
}
