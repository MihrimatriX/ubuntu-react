// Writer's page as the browser edits it: reading it back into the document model, keeping the selection, breaking it
// into A4 pages, and the table commands.
import {
  INDENT,
  join,
  PARAGRAPHS,
  type Align,
  type Block,
  type Look,
  type ParagraphTag,
  type Run,
} from "../../lib/odt";

/** A4 at 96 dpi with 2 cm margins, and the gap drawn between two pages. */
export const PAGE = { width: 794, height: 1123, margin: 76, gap: 24 };

const isElement = (node: Node | null | undefined): node is HTMLElement => node instanceof HTMLElement;
const isTag = (tag: string): tag is ParagraphTag => tag in PARAGRAPHS;
const ALIGN = /^(center|right|justify)$/;

const rgbToHex = (color: string) => {
  const [red, green, blue, alpha] = color.match(/[\d.]+/g)?.map(Number) ?? [];
  if (color[0] === "#" || red === undefined) return color[0] === "#" ? color : undefined;
  if (alpha === 0) return undefined;
  return `#${[red, green!, blue!].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
};
const POINTS: Record<string, number> = { "x-small": 7.5, small: 10, medium: 12, large: 13.5, "x-large": 18, "xx-large": 24, "xxx-large": 36 }; // prettier-ignore
const toPoints = (size: string) => POINTS[size] ?? (size.endsWith("pt") ? parseFloat(size) : size.endsWith("px") ? parseFloat(size) * 0.75 : undefined); // prettier-ignore

/** What an element adds to the look of the text in it. */
function lookOf(element: HTMLElement, look: Look, tag: ParagraphTag): Look {
  const name = element.tagName;
  const { style } = element;
  const line = style.textDecorationLine || style.textDecoration;
  const weight = style.fontWeight;
  const base = PARAGRAPHS[tag];
  const size = toPoints(style.fontSize);
  const font = (style.fontFamily || element.getAttribute("face") || "").split(",")[0]!.replace(/["']/g, "").trim();
  const color = style.color || element.getAttribute("color");
  const next: Look = { ...look };
  if (name === "B" || name === "STRONG" || /bold|[6-9]00/.test(weight)) next.bold = true;
  else if (/normal|[1-4]00/.test(weight)) delete next.bold;
  if (name === "I" || name === "EM" || style.fontStyle === "italic") next.italic = true;
  if (name === "U" || line.includes("underline")) next.underline = true;
  if (/^(S|STRIKE|DEL)$/.test(name) || line.includes("line-through")) next.strike = true;
  if (name === "SUB" || name === "SUP") next.script = name === "SUB" ? "sub" : "super";
  if (color) next.color = rgbToHex(color);
  if (style.backgroundColor) next.background = rgbToHex(style.backgroundColor);
  if (font) next.font = font;
  if (size) next.size = Math.round(size * 2) / 2;
  if (name === "A") {
    next.link = element.getAttribute("href") ?? undefined;
    delete next.underline;
  }
  if (next.font === base.font) delete next.font;
  if (next.size === base.size) delete next.size;
  if (next.color === "#000000") delete next.color;
  if (base.bold) delete next.bold;
  return Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)) as Look;
}

function runsOf(node: Node, look: Look, tag: ParagraphTag): Run[] {
  return [...node.childNodes].flatMap((child): Run[] => {
    if (child instanceof Text) return child.data ? [{ ...look, text: child.data.replaceAll("\u200b", "").replace(/\u00a0/g, " ") }] : []; // prettier-ignore
    if (child instanceof HTMLImageElement)
      return child.src.startsWith("data:image/") ? [{ image: child.src, width: child.width || 320, height: child.height || 240 }] : []; // prettier-ignore
    if (!isElement(child) || /^(SCRIPT|STYLE|META|TITLE)$/.test(child.tagName)) return [];
    if (child.tagName === "BR") return [{ ...look, text: "\n" }];
    return runsOf(child, lookOf(child, look, tag), tag);
  });
}

/** A line break that only keeps an empty line open is not part of the text. */
function tidyRuns(runs: Run[]): Run[] {
  const joined = join(runs);
  const last = joined.at(-1);
  if (last && "text" in last && last.text.endsWith("\n")) {
    const text = last.text.slice(0, -1);
    return text ? [...joined.slice(0, -1), { ...last, text }] : joined.slice(0, -1);
  }
  return joined;
}

const BLOCK =
  /^(P|H[1-6]|DIV|BLOCKQUOTE|PRE|UL|OL|LI|TABLE|SECTION|ARTICLE|HEADER|FOOTER|MAIN|FIGURE|DL|DD|DT|HR|ADDRESS|FORM)$/;
const holdsBlocks = (element: HTMLElement) => [...element.children].some((child) => BLOCK.test(child.tagName));

/** Reads the page, or a pasted fragment. Text outside any paragraph gets one of its own. */
export function readBlocks(root: Node): Block[] {
  const blocks: Block[] = [];
  let loose: Run[] = [];
  const flush = () => {
    const runs = tidyRuns(loose);
    if (runs.some((run) => !("text" in run) || run.text.trim())) blocks.push({ kind: "p", tag: "p", runs });
    loose = [];
  };
  for (const node of root.childNodes) {
    if (!isElement(node) || !BLOCK.test(node.tagName)) {
      const holder = document.createElement("span");
      if (isElement(node) && holdsBlocks(node)) {
        flush();
        blocks.push(...readBlocks(node));
      } else {
        holder.append(node.cloneNode(true));
        loose.push(...runsOf(holder, {}, "p"));
      }
      continue;
    }
    flush();
    const name = node.tagName;
    if (name === "HR") continue;
    if (name === "UL" || name === "OL") blocks.push(readList(node));
    else if (name === "TABLE")
      blocks.push({
        kind: "table",
        rows: [...(node as HTMLTableElement).rows].map((row) =>
          [...row.cells].map((cell) => {
            const inner = readBlocks(cell);
            return inner.length ? inner : [{ kind: "p", tag: "p", runs: [] }];
          }),
        ),
      });
    else if (holdsBlocks(node)) blocks.push(...readBlocks(node));
    else {
      const lower = name.toLowerCase();
      const tag = isTag(lower) ? lower : /^h6$/.test(lower) ? "h5" : "p";
      const align = (node.style.textAlign || node.getAttribute("align")) ?? "";
      const indent = Math.round(parseFloat(node.style.marginLeft || "0") / INDENT);
      blocks.push({
        kind: "p",
        tag,
        ...(ALIGN.test(align) && { align: align as Align }),
        ...(indent > 0 && { indent }),
        ...(node.style.breakBefore === "page" && { pageBreak: true }),
        runs: tidyRuns(runsOf(node, lookOf(node, {}, tag), tag)),
      });
    }
  }
  flush();
  return blocks;
}

function readList(list: HTMLElement): Block {
  const items: Block[][] = [];
  for (const child of list.children) {
    // Browsers nest an indented list next to its item instead of inside it.
    if (/^(UL|OL)$/.test(child.tagName)) {
      if (!items.length) items.push([{ kind: "p", tag: "p", runs: [] }]);
      items.at(-1)!.push(readList(child as HTMLElement));
    } else {
      const inner = readBlocks(child);
      items.push(inner[0]?.kind === "p" ? inner : [{ kind: "p", tag: "p", runs: [] }, ...inner]);
    }
  }
  return { kind: "list", ordered: list.tagName === "OL", items };
}

/* ---------- Selection ---------- */

export type Span = [start: number, end: number];
const isLeaf = (node: Node) => node instanceof Text || (isElement(node) && /^(BR|IMG)$/.test(node.tagName));
const sizeOf = (node: Node) => (node instanceof Text ? node.length : 1);
/** Paragraphs count as one position each, so an empty one can be told from its neighbors. */
const isStop = (node: Node) => isElement(node) && (isTag(node.tagName.toLowerCase()) || /^(LI|TD)$/.test(node.tagName));

const walk = (root: Node) => document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);

export function saveSelection(root: HTMLElement): Span | null {
  const selection = getSelection();
  if (!selection?.rangeCount || !root.contains(selection.anchorNode)) return null;
  const range = selection.getRangeAt(0);
  const offsetOf = (container: Node, offset: number) => {
    let count = 0;
    const walker = walk(root);
    const target = container instanceof Text ? container : container.childNodes[offset];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node === target) return count + (container instanceof Text ? offset : 0) + (isStop(node) ? 1 : 0);
      // The end of an element: everything in it has been counted when the walk leaves it.
      if (!target && !container.contains(node) && container.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) return count; // prettier-ignore
      count += isLeaf(node) ? sizeOf(node) : Number(isStop(node));
    }
    return count;
  };
  return [offsetOf(range.startContainer, range.startOffset), offsetOf(range.endContainer, range.endOffset)];
}

export function restoreSelection(root: HTMLElement, [start, end]: Span) {
  const pointAt = (offset: number): [Node, number] => {
    let count = 0;
    const walker = walk(root);
    let last: [Node, number] = [root, 0];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (isStop(node)) {
        count++;
        if (count === offset && !(node.firstChild instanceof Text)) return [node, 0];
      } else if (isLeaf(node)) {
        const size = sizeOf(node);
        if (offset <= count + size && offset >= count) {
          if (node instanceof Text) return [node, offset - count];
          const index = [...node.parentNode!.childNodes].indexOf(node as ChildNode);
          return [node.parentNode!, index + Math.min(1, offset - count)];
        }
        count += size;
        last = node instanceof Text ? [node, size] : [node.parentNode!, node.parentNode!.childNodes.length];
      }
    }
    return last;
  };
  const range = document.createRange();
  range.setStart(...pointAt(start));
  range.setEnd(...pointAt(end));
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(range);
}

/** The nearest element around the selection that `selector` matches, within the page. */
export function around(root: HTMLElement, selector: string): HTMLElement | null {
  const node = getSelection()?.anchorNode;
  const element = (isElement(node) ? node : node?.parentElement)?.closest<HTMLElement>(selector);
  return element && element !== root && root.contains(element) ? element : null;
}

/** The paragraphs the selection touches. */
export function selectedParagraphs(root: HTMLElement): HTMLElement[] {
  const selection = getSelection();
  if (!selection?.rangeCount) return [];
  const range = selection.getRangeAt(0);
  const all = [...root.querySelectorAll<HTMLElement>(Object.keys(PARAGRAPHS).join())].filter((block) =>
    range.intersectsNode(block),
  );
  const own = around(root, Object.keys(PARAGRAPHS).join());
  return all.length ? all : own ? [own] : [];
}

/** Every place `query` occurs. A match can span differently formatted text, but not two paragraphs. */
export function findAll(root: HTMLElement, query: string, matchCase: boolean): Range[] {
  if (!query) return [];
  const wanted = matchCase ? query : query.toLowerCase();
  const paragraphs = new Map<Element, Text[]>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const block = node.parentElement!.closest("p,h1,h2,h3,h4,h5,blockquote,pre,li,td") ?? root;
    paragraphs.set(block, [...(paragraphs.get(block) ?? []), node]);
  }
  return [...paragraphs.values()].flatMap((nodes) => {
    const text = nodes.map((node) => node.data).join("").replaceAll("\u00a0", " "); // prettier-ignore
    const source = matchCase ? text : text.toLowerCase();
    const locate = (offset: number, atEnd: boolean): [Text, number] => {
      let rest = offset;
      for (const node of nodes) {
        if (rest < node.length || (atEnd && rest === node.length)) return [node, rest];
        rest -= node.length;
      }
      return [nodes.at(-1)!, nodes.at(-1)!.length];
    };
    const found: Range[] = [];
    for (let at = source.indexOf(wanted); at >= 0; at = source.indexOf(wanted, at + wanted.length)) {
      const range = document.createRange();
      range.setStart(...locate(at, false));
      range.setEnd(...locate(at + wanted.length, true));
      found.push(range);
    }
    return found;
  });
}

/* ---------- Pages ---------- */

/**
 * Moves blocks that would cross the end of a page to the next one. The space comes from CSS rules beside the document
 * (`scope` selects the page), so the document itself never contains it.
 */
export function paginate(root: HTMLElement, sheet: HTMLStyleElement, scope: string): number {
  sheet.textContent = "";
  const box = root.getBoundingClientRect();
  const scale = box.width / (PAGE.width - 2 * PAGE.margin) || 1;
  const pitch = PAGE.height + PAGE.gap;
  const inner = PAGE.height - 2 * PAGE.margin;
  const blocks = ([...root.children] as HTMLElement[]).map((block) => {
    const rect = block.getBoundingClientRect();
    return {
      top: (rect.top - box.top) / scale,
      bottom: (rect.bottom - box.top) / scale,
      forced: block.style.breakBefore === "page",
    };
  });
  const rules: string[] = [];
  let shift = 0;
  let end = 0;
  blocks.forEach(({ top, bottom, forced }, index) => {
    const start = top + shift;
    const page = Math.floor(start / pitch);
    const first = page * pitch;
    const crosses = bottom + shift > first + inner + 1 && start > first + 1 && bottom - top <= inner;
    if (crosses || start > first + inner || (forced && start > first + 1)) {
      const move = (page + 1) * pitch - start;
      const gap = top - (blocks[index - 1]?.bottom ?? 0);
      rules.push(`${scope}>:nth-child(${index + 1}){margin-top:${(gap + move).toFixed(2)}px!important}`);
      shift += move;
    }
    end = bottom + shift;
  });
  sheet.textContent = rules.join("");
  return Math.max(1, Math.ceil((end - inner) / pitch) + 1);
}

/* ---------- Structure ---------- */

const INNER = "p > :is(ul, ol, table, p, h1, h2, h3, h4, h5, blockquote, pre, div)";
const INLINE = (node: Node) => !(isElement(node) && BLOCK.test(node.tagName));

const lineOf = (node: Node | null) =>
  (isElement(node) ? node : node?.parentElement)?.closest<HTMLElement>("p,h1,h2,h3,h4,h5,blockquote,pre,li,td");
function placeIn(line: HTMLElement, column: number) {
  let rest = column;
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (rest <= node.length) return getSelection()!.collapse(node, rest);
    rest -= node.length;
  }
}

/** Runs `change`, which may wrap or move the text but not replace it, and leaves the cursor in the same text. */
export function keepingCursor(change: () => void) {
  const selection = getSelection()!;
  const { anchorNode, anchorOffset, focusNode, focusOffset, isCollapsed } = selection;
  const line = lineOf(focusNode);
  const before = document.createRange();
  if (line) {
    before.selectNodeContents(line);
    before.setEnd(focusNode!, focusOffset);
  }
  const column = before.toString().length;
  change();
  if (!anchorNode?.isConnected || !focusNode?.isConnected) {
    // The browser wrote the line anew: count the characters up to the cursor.
    const next = lineOf(selection.focusNode);
    if (line && next && isCollapsed) placeIn(next, column);
    return;
  }
  const length = (node: Node) => (node instanceof Text ? node.length : node.childNodes.length);
  selection.setBaseAndExtent(anchorNode, Math.min(anchorOffset, length(anchorNode)), focusNode, Math.min(focusOffset, length(focusNode))); // prettier-ignore
}

/** Lists that the browser puts inside the paragraph they were made from go beside it, and loose text gets a paragraph. */
export function straighten(root: HTMLElement) {
  if (!root.querySelector(INNER) && ![...root.childNodes].some(INLINE)) return;
  keepingCursor(() => {
    const holdsAnything = (block: HTMLElement) => block.textContent || block.querySelector("img,ul,ol,table");
    for (let block = root.querySelector(INNER); block; block = root.querySelector(INNER)) {
      const parent = block.parentElement!;
      const rest = parent.cloneNode() as HTMLElement;
      while (block.nextSibling) rest.append(block.nextSibling);
      parent.after(block, ...(holdsAnything(rest) ? [rest] : []));
      if (!holdsAnything(parent)) parent.remove();
    }
    let open: HTMLElement | null = null;
    for (const node of [...root.childNodes]) {
      if (!INLINE(node)) open = null;
      else if (isElement(node) && node.tagName === "BR" && open) {
        node.remove();
        open = null;
      } else {
        if (!open) node.before((open = document.createElement("p")));
        open.append(node);
        if (isElement(node) && node.tagName === "BR") open = null;
      }
    }
  });
}

/** Puts whole paragraphs, lists or tables where the cursor is, splitting the paragraph it stands in. */
export function insertBlocks(root: HTMLElement, html: string) {
  const selection = getSelection()!;
  if (!selection.isCollapsed) document.execCommand("delete");
  const holder = around(root, "td") ?? root;
  const childAt = () => {
    let node: Node | null = selection.anchorNode;
    while (node && node.parentNode !== holder) node = node.parentNode;
    return node as HTMLElement | null;
  };
  const template = document.createElement("template");
  template.innerHTML = html;
  const added = [...template.content.children] as HTMLElement[];
  const last = added.at(-1);
  if (!last) return;
  const isEmpty = (block: HTMLElement) => !block.textContent && !block.querySelector("img,table");
  const block = childAt();
  if (!block) holder.append(...added);
  else if (isEmpty(block)) block.replaceWith(...added);
  else {
    const range = document.createRange();
    range.selectNodeContents(block);
    range.setStart(selection.focusNode!, selection.focusOffset);
    // At the end of its paragraph the cursor needs no split.
    if (range.toString() && /^(P|H\d|PRE|BLOCKQUOTE)$/.test(block.tagName)) {
      document.execCommand("insertParagraph");
      childAt()!.before(...added);
    } else block.after(...added);
  }
  const first = added[0]!;
  // A table is filled from its first cell on; after text the cursor stands at its end.
  const target = first.querySelector<HTMLElement>("td > p") ?? last;
  selection.selectAllChildren(target);
  if (target === last) selection.collapseToEnd();
  else selection.collapseToStart();
}

/* ---------- Tables ---------- */

export type TableCommand =
  "rowAbove" | "rowBelow" | "columnBefore" | "columnAfter" | "deleteRow" | "deleteColumn" | "deleteTable";
const caretIn = (cell: HTMLElement | undefined) => {
  if (cell) getSelection()?.collapse(cell.querySelector("p") ?? cell, 0);
};
const fillCell = (cell: HTMLTableCellElement) => {
  cell.innerHTML = "<p><br></p>";
  return cell;
};

export function editTable(root: HTMLElement, command: TableCommand) {
  const cell = around(root, "td,th") as HTMLTableCellElement | null;
  const table = cell?.closest("table");
  const row = cell?.closest("tr");
  if (!cell || !table || !row) return;
  const { rowIndex } = row;
  const { cellIndex } = cell;
  if (command === "rowAbove" || command === "rowBelow") {
    const added = table.insertRow(rowIndex + Number(command === "rowBelow"));
    while (added.cells.length < row.cells.length) fillCell(added.insertCell());
    return caretIn(added.cells[cellIndex]);
  }
  if (command === "columnBefore" || command === "columnAfter") {
    const at = cellIndex + Number(command === "columnAfter");
    for (const line of table.rows) fillCell(line.insertCell(Math.min(at, line.cells.length)));
    return caretIn(row.cells[at]);
  }
  if (command === "deleteRow") table.deleteRow(rowIndex);
  else if (command === "deleteColumn")
    for (const line of table.rows) if (line.cells[cellIndex]) line.deleteCell(cellIndex);
  if (command !== "deleteTable" && table.rows.length && table.rows[0]!.cells.length)
    return caretIn(
      table.rows[Math.min(rowIndex, table.rows.length - 1)]!.cells[
        Math.min(cellIndex, table.rows[0]!.cells.length - 1)
      ],
    );
  const after = document.createElement("p");
  after.append(document.createElement("br"));
  table.replaceWith(after);
  getSelection()?.collapse(after, 0);
}

/** Tab and Shift+Tab in a table; the last cell starts a new row. */
export function nextCell(root: HTMLElement, back: boolean) {
  const cell = around(root, "td,th");
  const cells = [...(cell?.closest("table")?.querySelectorAll<HTMLElement>("td,th") ?? [])];
  const next = cells[cells.indexOf(cell!) + (back ? -1 : 1)];
  if (next) caretIn(next);
  else if (!back) {
    editTable(root, "rowBelow");
    caretIn(around(root, "tr")?.querySelector<HTMLElement>("td,th") ?? undefined);
  }
}
