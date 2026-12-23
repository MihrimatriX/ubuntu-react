// The OpenDocument package both office apps save: a zip whose first entry names the type, a manifest and the XML parts.
// Also the style lookup they share when reading files that LibreOffice wrote.
import { elements, parseXml, xml, type XmlNode } from "./xml";
import { unzip, zip, type ZipEntry } from "./zip";

export const ODT_MIME = "application/vnd.oasis.opendocument.text";
export const ODS_MIME = "application/vnd.oasis.opendocument.spreadsheet";

const NAMESPACES = {
  "xmlns:office": "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
  "xmlns:style": "urn:oasis:names:tc:opendocument:xmlns:style:1.0",
  "xmlns:text": "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
  "xmlns:table": "urn:oasis:names:tc:opendocument:xmlns:table:1.0",
  "xmlns:draw": "urn:oasis:names:tc:opendocument:xmlns:drawing:1.0",
  "xmlns:fo": "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0",
  "xmlns:svg": "urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0",
  "xmlns:number": "urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0",
  "xmlns:xlink": "http://www.w3.org/1999/xlink",
  "xmlns:of": "urn:oasis:names:tc:opendocument:xmlns:of:1.2",
  "office:version": "1.3",
};
/** One XML part, from its root element's name and content. */
export const part = (name: string, content: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n${xml(name, NAMESPACES, content)}`;

const bytes = (text: string) => new TextEncoder().encode(text);

export async function packOdf(mime: string, parts: Record<string, string>, media: ZipEntry[] = []): Promise<Blob> {
  const names = [...Object.keys(parts), ...media.map(({ name }) => name)];
  const typeOf = (name: string) =>
    name.endsWith(".xml")
      ? "text/xml"
      : `image/${name.split(".").at(-1)!.replace("jpg", "jpeg").replace("svg", "svg+xml")}`;
  const manifest = xml(
    "manifest:manifest",
    { "xmlns:manifest": "urn:oasis:names:tc:opendocument:xmlns:manifest:1.0", "manifest:version": "1.3" },
    [["/", mime], ...names.map((name) => [name, typeOf(name)])]
      .map(([path, type]) => xml("manifest:file-entry", { "manifest:full-path": path, "manifest:media-type": type }))
      .join(""),
  );
  const packed = await zip([
    { name: "mimetype", data: bytes(mime) },
    ...Object.entries(parts).map(([name, text]) => ({ name, data: bytes(text) })),
    ...media,
    { name: "META-INF/manifest.xml", data: bytes(`<?xml version="1.0" encoding="UTF-8"?>\n${manifest}`) },
  ]);
  return new Blob([packed], { type: mime });
}

export type OdfPackage = { content: XmlNode; styles: Styles; file: (name: string) => ZipEntry | undefined };

export async function unpackOdf(blob: Blob, mime: string): Promise<OdfPackage> {
  const entries = await unzip(blob);
  const file = (name: string) => entries.find((entry) => entry.name === name);
  const read = (name: string) => {
    const entry = file(name);
    return entry && parseXml(new TextDecoder().decode(entry.data));
  };
  const type = file("mimetype");
  const content = read("content.xml");
  if (!content || !type || !new TextDecoder().decode(type.data).startsWith(mime))
    throw new Error("Not a document of this kind");
  return { content, styles: new Styles([read("styles.xml"), content]), file };
}

export type Properties = Record<string, string>;
/** Styles by family and name, with what they inherit resolved. */
export class Styles {
  private all = new Map<string, XmlNode>();
  /** List and number styles, which have elements of their own. */
  readonly special = new Map<string, XmlNode>();

  constructor(parts: (XmlNode | undefined)[]) {
    for (const root of parts)
      for (const group of elements(elements(root)[0]).filter(({ name }) => /^office:(automatic-)?styles$/.test(name)))
        for (const node of elements(group)) {
          const name = node.attrs["style:name"];
          if (!name) continue;
          if (node.name === "style:style") this.all.set(`${node.attrs["style:family"]}/${name}`, node);
          else this.special.set(name, node);
        }
  }

  get = (family: string, name: string | undefined) => (name ? this.all.get(`${family}/${name}`) : undefined);

  /** The style and its ancestors, nearest first. */
  chain(family: string, name: string | undefined): XmlNode[] {
    const found: XmlNode[] = [];
    for (let node = this.get(family, name); node && !found.includes(node);)
      node = this.get(family, (found.push(node), node.attrs["style:parent-style-name"]));
    return found;
  }

  /** Attributes of e.g. style:text-properties, over the styles of `chain` up to the first one `stop` accepts. */
  properties(chain: XmlNode[], element: string, stop: (style: XmlNode) => boolean = () => false): Properties {
    const end = chain.findIndex(stop);
    return Object.assign(
      {},
      ...(end < 0 ? chain : chain.slice(0, end)).toReversed().map((style) => elements(style, element)[0]?.attrs),
    ) as Properties;
  }
}

/** "2.54cm", "1in", "12pt" → pixels at 96 per inch. */
export function toPx(length: string | undefined): number | undefined {
  const [, value, unit] = length?.match(/^(-?[\d.]+)(cm|mm|in|pt|pc|px)$/) ?? [];
  if (!value) return undefined;
  return Number(value) * { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 }[unit as "cm"]!;
}
export const toCm = (px: number) => `${((px / 96) * 2.54).toFixed(3)}cm`;
