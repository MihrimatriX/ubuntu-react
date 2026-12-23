// Writer's document as plain data, and its two forms: the HTML that is edited on the page, and OpenDocument text
// (.odt) for LibreOffice, Word or Google Docs. Reading keeps what the model knows and drops the rest.
import { ODT_MIME, packOdf, part, toCm, toPx, unpackOdf, type OdfPackage, type Properties, type Styles } from "./odf";
import { elements, escapeXml, xml, type XmlNode } from "./xml";
import type { ZipEntry } from "./zip";

export type ParagraphTag = "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "blockquote" | "pre";
type ParagraphStyle = { name: string; font: string; size: number; bold?: boolean; level?: number };
/** The paragraph styles of the toolbar by the HTML element that stands for them. */
export const PARAGRAPHS: Record<ParagraphTag, ParagraphStyle> = {
  p: { name: "Default Paragraph Style", font: "Liberation Serif", size: 12 },
  h1: { name: "Title", font: "Liberation Sans", size: 28, bold: true },
  h2: { name: "Subtitle", font: "Liberation Sans", size: 18 },
  h3: { name: "Heading 1", font: "Liberation Sans", size: 18, bold: true, level: 1 },
  h4: { name: "Heading 2", font: "Liberation Sans", size: 16, bold: true, level: 2 },
  h5: { name: "Heading 3", font: "Liberation Sans", size: 14, bold: true, level: 3 },
  blockquote: { name: "Quotations", font: "Liberation Serif", size: 12 },
  pre: { name: "Preformatted Text", font: "Liberation Mono", size: 10 },
};
export type Align = "left" | "center" | "right" | "justify";

export type Look = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  script?: "sub" | "super";
  color?: string;
  background?: string;
  font?: string;
  /** Points. */
  size?: number;
  link?: string;
};
export type Run = (Look & { text: string }) | { image: string; width: number; height: number };
export type Paragraph = {
  kind: "p";
  tag: ParagraphTag;
  align?: Align;
  indent?: number;
  pageBreak?: boolean;
  runs: Run[];
};
export type ListBlock = { kind: "list"; ordered: boolean; items: Block[][] };
export type Table = { kind: "table"; rows: Block[][][] };
export type Block = Paragraph | ListBlock | Table;

/** One indent step: 1.25 cm. */
export const INDENT = 47;
export const paragraph = (text = "", tag: ParagraphTag = "p"): Paragraph => ({
  kind: "p",
  tag,
  runs: text ? [{ text }] : [],
});
export const plainText = (blocks: Block[]): string =>
  blocks
    .map((block) => {
      if (block.kind === "p") return block.runs.map((run) => ("text" in run ? run.text : "")).join("");
      if (block.kind === "list") return block.items.map(plainText).join("\n");
      return block.rows.map((row) => row.map(plainText).join("\t")).join("\n");
    })
    .join("\n");

/* ---------- HTML ---------- */

const safeLink = (url: string) => (/^(https?:|mailto:|#)/i.test(url) ? url : `https://${url.replace(/^\w+:/, "")}`);
const cssValue = (value: string) => value.replace(/[^\w\s#.,()%-]/g, "");
export const fontStack = (font: string) =>
  `'${cssValue(font)}', ${/mono|courier/i.test(font) ? "'Ubuntu Sans Mono Variable', monospace" : /serif|times|georgia|roman/i.test(font) && !/sans/i.test(font) ? "'Times New Roman', serif" : "Arial, sans-serif"}`; // prettier-ignore

function runHtml(run: Run): string {
  if ("image" in run)
    return `<img src="${escapeXml(run.image)}" width="${Math.round(run.width)}" height="${Math.round(run.height)}">`;
  let html = escapeXml(run.text).replaceAll("\n", "<br>");
  const css = [
    run.color && `color:${cssValue(run.color)}`,
    run.background && `background-color:${cssValue(run.background)}`,
    run.font && `font-family:${fontStack(run.font)}`,
    run.size && `font-size:${run.size}pt`,
  ].filter(Boolean);
  if (css.length) html = `<span style="${css.join(";")}">${html}</span>`;
  if (run.script) html = run.script === "sub" ? `<sub>${html}</sub>` : `<sup>${html}</sup>`;
  if (run.strike) html = `<strike>${html}</strike>`;
  if (run.underline) html = `<u>${html}</u>`;
  if (run.italic) html = `<i>${html}</i>`;
  if (run.bold) html = `<b>${html}</b>`;
  return run.link ? `<a href="${escapeXml(safeLink(run.link))}">${html}</a>` : html;
}
const runsHtml = (runs: Run[]) => runs.map(runHtml).join("") || "<br>";

export const toHtml = (blocks: Block[]): string =>
  blocks
    .map((block): string => {
      if (block.kind === "table")
        return `<table><tbody>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${toHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      if (block.kind === "list") {
        const tag = block.ordered ? "ol" : "ul";
        // A list item's first paragraph is written without <p>, which is what the browser's editing expects.
        const item = ([first, ...rest]: Block[]) =>
          first?.kind === "p" ? runsHtml(first.runs) + toHtml(rest) : toHtml(first ? [first, ...rest] : []);
        return `<${tag}>${block.items.map((blocks) => `<li>${item(blocks)}</li>`).join("")}</${tag}>`;
      }
      const css = [
        block.align && block.align !== "left" && `text-align:${block.align}`,
        block.indent && `margin-left:${block.indent * INDENT}px`,
        block.pageBreak && "break-before:page",
      ].filter(Boolean);
      return `<${block.tag}${css.length ? ` style="${css.join(";")}"` : ""}>${runsHtml(block.runs)}</${block.tag}>`;
    })
    .join("");

/* ---------- Writing .odt ---------- */

const styleName = (name: string) => name.replaceAll(" ", "_20_");
const namedStyle = (tag: ParagraphTag) => (tag === "p" ? "Standard" : styleName(PARAGRAPHS[tag].name));
const lookProperties = (look: Look) => ({
  "fo:font-weight": look.bold ? "bold" : undefined,
  "fo:font-style": look.italic ? "italic" : undefined,
  "style:text-underline-style": look.underline ? "solid" : undefined,
  "style:text-line-through-style": look.strike ? "solid" : undefined,
  "style:text-position": look.script && `${look.script} 58%`,
  "fo:color": look.color,
  "fo:background-color": look.background,
  "fo:font-family": look.font && `'${look.font}'`,
  "fo:font-size": look.size && `${look.size}pt`,
});

/** Text with the elements OpenDocument has for repeated spaces, tabs and line breaks. */
const textXml = (text: string) =>
  escapeXml(text)
    .replace(/^ | {2,}| $/g, (spaces) =>
      spaces.length > 1 ? ` ${xml("text:s", { "text:c": spaces.length - 1 })}` : xml("text:s"),
    )
    .replaceAll("\t", "<text:tab/>")
    .replaceAll("\n", "<text:line-break/>");

const imageType = (url: string) =>
  url
    .match(/^data:image\/([\w+.-]+)/)?.[1]
    ?.replace("jpeg", "jpg")
    .replace("svg+xml", "svg") ?? "png";
function dataBytes(url: string): Uint8Array<ArrayBuffer> {
  const [head = "", body = ""] = url.split(/,(.*)/s);
  return head.endsWith(";base64")
    ? Uint8Array.from(atob(body), (char) => char.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(body));
}

export function writeOdt(blocks: Block[]): Promise<Blob> {
  const automatic = new Map<string, string>();
  const media: ZipEntry[] = [];
  /** The name of the automatic style with this content. */
  const styled = (prefix: string, family: string, parent: string | undefined, content: string) => {
    const key = [family, parent, content].join("|");
    const known = automatic.get(key)?.match(/style:name="([^"]+)"/)?.[1];
    if (known) return known;
    const name = `${prefix}${automatic.size + 1}`;
    automatic.set(key, xml("style:style", { "style:name": name, "style:family": family, "style:parent-style-name": parent }, content)); // prettier-ignore
    return name;
  };
  const runXml = (run: Run): string => {
    if ("image" in run) {
      const name = `Pictures/${media.length + 1}.${imageType(run.image)}`;
      media.push({ name, data: dataBytes(run.image) });
      return xml(
        "draw:frame",
        { "draw:name": `Image${media.length}`, "text:anchor-type": "as-char", "svg:width": toCm(run.width), "svg:height": toCm(run.height) }, // prettier-ignore
        xml("draw:image", {
          "xlink:href": name,
          "xlink:type": "simple",
          "xlink:show": "embed",
          "xlink:actuate": "onLoad",
        }),
      );
    }
    const properties = lookProperties(run);
    let text = textXml(run.text);
    if (Object.values(properties).some(Boolean))
      text = xml("text:span", { "text:style-name": styled("T", "text", undefined, xml("style:text-properties", properties)) }, text); // prettier-ignore
    return run.link ? xml("text:a", { "xlink:type": "simple", "xlink:href": safeLink(run.link) }, text) : text;
  };
  const blockXml = (block: Block): string => {
    if (block.kind === "list")
      return xml(
        "text:list",
        { "text:style-name": block.ordered ? "Numbering" : "Bullets" },
        block.items.map((item) => xml("text:list-item", {}, item.map(blockXml).join(""))).join(""),
      );
    if (block.kind === "table") {
      const columns = Math.max(...block.rows.map((row) => row.length));
      const cell = styled("C", "table-cell", undefined, xml("style:table-cell-properties", { "fo:border": "0.5pt solid #000000", "fo:padding": "0.1cm" })); // prettier-ignore
      return xml(
        "table:table",
        {},
        xml("table:table-column", { "table:number-columns-repeated": columns }) +
          block.rows
            .map((row) =>
              xml(
                "table:table-row",
                {},
                row
                  .map((blocks) =>
                    xml(
                      "table:table-cell",
                      { "table:style-name": cell, "office:value-type": "string" },
                      blocks.map(blockXml).join(""),
                    ),
                  )
                  .join(""),
              ),
            ) // prettier-ignore
            .join(""),
      );
    }
    const { tag } = block;
    const { level } = PARAGRAPHS[tag];
    const properties = {
      "fo:text-align":
        block.align && { left: "start", center: "center", right: "end", justify: "justify" }[block.align],
      "fo:margin-left": block.indent ? toCm(block.indent * INDENT) : undefined,
      "fo:break-before": block.pageBreak ? "page" : undefined,
    };
    const name = Object.values(properties).some(Boolean)
      ? styled("P", "paragraph", namedStyle(tag), xml("style:paragraph-properties", properties))
      : namedStyle(tag);
    return xml(level ? "text:h" : "text:p", { "text:style-name": name, "text:outline-level": level }, block.runs.map(runXml).join("")); // prettier-ignore
  };

  const body = blocks.map(blockXml).join("");
  const levels = (ordered: boolean) =>
    Array.from({ length: 10 }, (_, index) =>
      xml(
        `text:list-level-style-${ordered ? "number" : "bullet"}`,
        {
          "text:level": index + 1,
          ...(ordered
            ? { "style:num-format": "1", "style:num-suffix": "." }
            : { "text:bullet-char": "•◦▪"[index % 3] }),
        },
        xml(
          "style:list-level-properties",
          { "text:list-level-position-and-space-mode": "label-alignment" },
          xml("style:list-level-label-alignment", { "text:label-followed-by": "listtab", "fo:text-indent": "-0.635cm", "fo:margin-left": `${(index + 2) * 0.635}cm` }), // prettier-ignore
        ),
      ),
    ).join("");
  const named = (Object.keys(PARAGRAPHS) as ParagraphTag[])
    .map((tag) => {
      const style = PARAGRAPHS[tag];
      return xml(
        "style:style",
        { "style:name": namedStyle(tag), "style:display-name": tag === "p" ? undefined : style.name, "style:family": "paragraph", "style:class": "text", "style:parent-style-name": tag === "p" ? undefined : "Standard", "style:default-outline-level": style.level }, // prettier-ignore
        xml("style:paragraph-properties", {
          "fo:text-align": tag === "h1" || tag === "h2" ? "center" : undefined,
          "fo:margin-top": tag[0] === "h" ? "0.42cm" : undefined,
          "fo:margin-bottom": tag[0] === "h" ? "0.21cm" : tag === "blockquote" ? "0.5cm" : undefined,
          "fo:margin-left": tag === "blockquote" ? "1cm" : undefined,
          "fo:margin-right": tag === "blockquote" ? "1cm" : undefined,
        }) + xml("style:text-properties", { "fo:font-family": `'${style.font}'`, "fo:font-size": `${style.size}pt`, "fo:font-weight": style.bold ? "bold" : undefined }), // prettier-ignore
      );
    })
    .join("");
  const layout = xml(
    "style:page-layout",
    { "style:name": "A4" },
    xml("style:page-layout-properties", { "fo:page-width": "21cm", "fo:page-height": "29.7cm", "style:print-orientation": "portrait", "fo:margin": "2cm" }), // prettier-ignore
  );
  return packOdf(
    ODT_MIME,
    {
      "content.xml": part(
        "office:document-content",
        xml("office:automatic-styles", {}, [...automatic.values()].join("")) +
          xml("office:body", {}, xml("office:text", {}, body)),
      ),
      "styles.xml": part(
        "office:document-styles",
        xml("office:styles", {}, named + xml("text:list-style", { "style:name": "Numbering" }, levels(true)) + xml("text:list-style", { "style:name": "Bullets" }, levels(false))) + // prettier-ignore
          xml("office:automatic-styles", {}, layout) +
          xml(
            "office:master-styles",
            {},
            xml("style:master-page", { "style:name": "Standard", "style:page-layout-name": "A4" }),
          ),
      ),
    },
    media,
  );
}

/* ---------- Reading .odt ---------- */

const tagByStyle = new Map((Object.keys(PARAGRAPHS) as ParagraphTag[]).map((tag) => [namedStyle(tag), tag]));

function lookOf(properties: Properties, base?: { font: string; size: number; bold?: boolean }): Look {
  const on = (value: string | undefined) => !!value && value !== "none";
  const font = (properties["fo:font-family"] ?? properties["style:font-name"])
    ?.replace(/^'|'$/g, "")
    .replace(/\d+$/, "");
  const size = properties["fo:font-size"]?.endsWith("pt") ? parseFloat(properties["fo:font-size"]) : undefined;
  const color = properties["fo:color"];
  const background = properties["fo:background-color"];
  const bold = /bold|[6-9]00/.test(properties["fo:font-weight"] ?? "");
  const position = properties["style:text-position"] ?? "";
  const look: Look = {
    bold: (bold && !base?.bold) || undefined,
    italic: properties["fo:font-style"] === "italic" || undefined,
    underline: on(properties["style:text-underline-style"]) || undefined,
    strike: on(properties["style:text-line-through-style"]) || undefined,
    script: /^(super|[1-9])/.test(position) ? "super" : /^(sub|-)/.test(position) ? "sub" : undefined,
    color: color && color !== "#000000" ? color : undefined,
    background: background && background !== "transparent" ? background : undefined,
    font: font && font !== base?.font ? font : undefined,
    size: size && size !== base?.size ? size : undefined,
  };
  return Object.fromEntries(Object.entries(look).filter(([, value]) => value !== undefined)) as Look;
}

const toBase64 = (data: Uint8Array) => {
  let text = "";
  for (let at = 0; at < data.length; at += 0x8000) text += String.fromCharCode(...data.subarray(at, at + 0x8000));
  return btoa(text);
};

class Reader {
  private styles: Styles;
  constructor(private pack: OdfPackage) {
    this.styles = pack.styles;
  }

  blocks(node: XmlNode): Block[] {
    return elements(node).flatMap((child): Block[] => {
      if (child.name === "text:p" || child.name === "text:h") return [this.paragraph(child)];
      if (child.name === "text:list") return [this.list(child)];
      if (child.name === "table:table") return [this.table(child)];
      // Sections, indexes and the like hold ordinary paragraphs.
      return /^text:(section|index-body|index-title|table-of-content)$/.test(child.name) ? this.blocks(child) : [];
    });
  }

  private paragraph(node: XmlNode): Paragraph {
    const chain = this.styles.chain("paragraph", node.attrs["text:style-name"]);
    const isNamed = (style: XmlNode) => tagByStyle.has(style.attrs["style:name"]!);
    const level = Math.min(3, Number(node.attrs["text:outline-level"] ?? 0));
    const tag = tagByStyle.get(chain.find(isNamed)?.attrs["style:name"] ?? "") ?? "p";
    const found = tag === "p" && node.name === "text:h" && level ? (`h${level + 2}` as ParagraphTag) : tag;
    const properties = this.styles.properties(chain, "style:paragraph-properties", isNamed);
    const align = ({ center: "center", end: "right", right: "right", justify: "justify", start: "left", left: "left" } as const)[properties["fo:text-align"] ?? ""]; // prettier-ignore
    const indent = Math.round((toPx(properties["fo:margin-left"]) ?? 0) / INDENT);
    const look = lookOf(this.styles.properties(chain, "style:text-properties", isNamed), PARAGRAPHS[found]);
    return {
      kind: "p",
      tag: found,
      ...(align && { align }),
      ...(indent > 0 && { indent }),
      ...(properties["fo:break-before"] === "page" && { pageBreak: true }),
      runs: join(this.runs(node, look)),
    };
  }

  private runs(node: XmlNode, look: Look): Run[] {
    return node.children.flatMap((child): Run[] => {
      if (typeof child === "string") return [{ ...look, text: child.replace(/\s+/g, " ") }];
      if (child.name === "text:s") return [{ ...look, text: " ".repeat(Number(child.attrs["text:c"] ?? 1)) }];
      if (child.name === "text:tab") return [{ ...look, text: "\t" }];
      if (child.name === "text:line-break") return [{ ...look, text: "\n" }];
      if (child.name === "text:span") {
        const chain = this.styles.chain("text", child.attrs["text:style-name"]);
        return this.runs(child, { ...look, ...lookOf(this.styles.properties(chain, "style:text-properties")) });
      }
      if (child.name === "text:a") return this.runs(child, { ...look, link: child.attrs["xlink:href"] });
      if (child.name === "draw:frame") return this.image(child);
      // Notes and comments would end up in the middle of the sentence; fields show their text.
      return /^(text:(note|soft-page-break)|office:annotation.*)$/.test(child.name) ? [] : this.runs(child, look);
    });
  }

  private image(frame: XmlNode): Run[] {
    const name = elements(frame, "draw:image")[0]?.attrs["xlink:href"]?.replace(/^\.\//, "");
    const file = name && this.pack.file(name);
    if (!file) return [];
    const type = name.split(".").at(-1)!.toLowerCase().replace("jpg", "jpeg").replace("svg", "svg+xml");
    const width = toPx(frame.attrs["svg:width"]) ?? 320;
    return [{ image: `data:image/${type};base64,${toBase64(file.data)}`, width, height: toPx(frame.attrs["svg:height"]) ?? width * 0.75 }]; // prettier-ignore
  }

  private list(node: XmlNode, inherited?: string): ListBlock {
    const name = node.attrs["text:style-name"] ?? inherited;
    const style = name ? this.styles.special.get(name) : undefined;
    const items = elements(node).filter((child) => /^text:list-(item|header)$/.test(child.name));
    return {
      kind: "list",
      ordered: elements(style)[0]?.name === "text:list-level-style-number",
      items: items.map(
        (item) =>
        elements(item).flatMap((child) => (child.name === "text:list" ? [this.list(child, name)] : this.blocks({ name: "", attrs: {}, children: [child] }))), // prettier-ignore
      ),
    };
  }

  private table(node: XmlNode): Table {
    const rows = (part: XmlNode): XmlNode[] =>
      elements(part).flatMap((child) =>
        child.name === "table:table-row" ? [child] : /^table:table-(header-)?rows$/.test(child.name) ? rows(child) : [],
      );
    return {
      kind: "table",
      rows: rows(node).map((row) =>
        elements(row, "table:table-cell").map((cell) => {
          const blocks = this.blocks(cell);
          return blocks.length ? blocks : [paragraph()];
        }),
      ),
    };
  }
}

/** Neighboring runs that look the same become one. */
export function join(runs: Run[]): Run[] {
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (
      last &&
      "text" in last &&
      "text" in run &&
      JSON.stringify({ ...last, text: "" }) === JSON.stringify({ ...run, text: "" })
    )
      joined[joined.length - 1] = { ...last, text: last.text + run.text };
    else if (!("text" in run) || run.text) joined.push(run);
  }
  return joined;
}

export async function readOdt(blob: Blob): Promise<Block[]> {
  const pack = await unpackOdf(blob, ODT_MIME);
  const body = elements(elements(elements(pack.content)[0], "office:body")[0], "office:text")[0];
  const blocks = body ? new Reader(pack).blocks(body) : [];
  return blocks.length ? blocks : [paragraph()];
}
