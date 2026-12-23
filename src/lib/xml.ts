// A small XML reader and writer for office files. It keeps elements, attributes and text; comments, processing
// instructions and doctypes are skipped, and nothing external is ever loaded.
export type XmlNode = { name: string; attrs: Record<string, string>; children: (XmlNode | string)[] };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return NAMED[name] ?? whole;
    const code = name[1]!.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

export function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: "", attrs: {}, children: [] };
  const stack = [root];
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([^\s/>]+)((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>|([^<]+)/g; // prettier-ignore
  for (const [, cdata, closing, name, attributes, empty, text] of source.matchAll(token)) {
    const parent = stack.at(-1)!;
    if (text !== undefined) parent.children.push(decode(text));
    else if (cdata !== undefined) parent.children.push(cdata);
    else if (closing) {
      if (stack.length < 2 || stack.pop()!.name !== name) throw new Error("The file is damaged");
    } else if (name) {
      const node: XmlNode = { name, attrs: {}, children: [] };
      for (const [, key, double, single] of attributes!.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
        node.attrs[key!] = decode(double ?? single ?? "");
      parent.children.push(node);
      if (!empty) stack.push(node);
    }
  }
  if (stack.length > 1) throw new Error("The file is damaged");
  return root;
}

export const elements = (node: XmlNode | undefined, name?: string) =>
  (node?.children ?? []).filter(
    (child): child is XmlNode => typeof child !== "string" && (!name || child.name === name),
  );

/** Every element called `name` below `node`, in document order. */
export const descendants = (node: XmlNode, name: string): XmlNode[] =>
  elements(node).flatMap((child) => [...(child.name === name ? [child] : []), ...descendants(child, name)]);

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
/** Escapes text for XML and HTML, dropping the control characters XML does not allow. */
export const escapeXml = (text: string) =>
  text.replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, "").replace(/[&<>"]/g, (char) => ENTITIES[char]!);

/** `<name a="1">content</name>`; attributes that are undefined are left out. `content` is markup already. */
export function xml(name: string, attrs: Record<string, string | number | undefined> = {}, content = ""): string {
  const list = Object.entries(attrs)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ` ${key}="${escapeXml(String(value))}"`)
    .join("");
  return content ? `<${name}${list}>${content}</${name}>` : `<${name}${list}/>`;
}
