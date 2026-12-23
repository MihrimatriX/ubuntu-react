// Calc's book as an OpenDocument spreadsheet (.ods) and back: values, formulas, number formats, cell styles and
// column widths of every sheet. Results are written next to the formulas, so other programs show them at once.
import { ODS_MIME, packOdf, part, toCm, toPx, unpackOdf, type Styles } from "./odf";
import {
  CellError,
  cellName,
  COLS,
  display,
  emptySheet,
  evaluator,
  fromOpenFormula,
  readInput,
  ROWS,
  styleOf,
  toOpenFormula,
  toSerial,
  usedArea,
  type Book,
  type Cell,
  type CellStyle,
  type NumberFormat,
  type Sheet,
  type Value,
} from "./sheet";
import { elements, escapeXml, xml, type XmlNode } from "./xml";

const DEFAULT_WIDTH = 86;
const isDate = (format: NumberFormat | undefined) => format === "date" || format === "time" || format === "datetime";
/** 45000.5 → "2023-03-15T12:00:00". */
const isoOf = (serial: number) =>
  new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86_400) * 1000).toISOString().slice(0, 19);
const duration = (serial: number) => {
  const seconds = Math.round(serial * 86_400);
  return `PT${Math.floor(seconds / 3600)}H${Math.floor(seconds / 60) % 60}M${seconds % 60}S`;
};

export function writeOds(book: Book): Promise<Blob> {
  const valueAt = evaluator(book);
  const styles = new Map<string, string>();
  const formats = new Map<string, string>();
  const columns = new Map<number, string>();

  const formatName = ({ format, decimals }: CellStyle) => {
    if (!format || format === "general" || format === "boolean") return undefined;
    const key = `${format}${decimals ?? ""}`;
    if (!formats.has(key)) {
      const name = `N${formats.size + 1}`;
      const places = { "number:decimal-places": decimals ?? 2, "number:min-decimal-places": decimals ?? 2, "number:min-integer-digits": 1 }; // prettier-ignore
      const long = { "number:style": "long" };
      const text = (content: string) => xml("number:text", {}, content);
      const day =
        xml("number:month", long) + text("/") + xml("number:day", long) + text("/") + xml("number:year", long);
      const time = xml("number:hours", long) + text(":") + xml("number:minutes", long);
      const [element, content] = {
        number: ["number-style", xml("number:number", { ...places, "number:grouping": "true" })],
        percent: ["percentage-style", xml("number:number", places) + text("%")],
        currency: ["currency-style", xml("number:currency-symbol", { "number:language": "en", "number:country": "US" }, "$") + xml("number:number", { ...places, "number:grouping": "true" })], // prettier-ignore
        date: ["date-style", day],
        time: ["time-style", `${time}${text(":")}${xml("number:seconds", long)}`],
        datetime: ["date-style", `${day}${text(" ")}${time}`],
        text: ["text-style", xml("number:text-content")],
      }[format] as [string, string];
      formats.set(key, xml(`number:${element}`, { "style:name": name }, content));
    }
    return `N${[...formats.keys()].indexOf(key) + 1}`;
  };
  const styleName = (style: CellStyle) => {
    if (!Object.values(style).some((value) => value !== undefined && value !== false)) return undefined;
    const content =
      xml("style:table-cell-properties", {
        "fo:background-color": style.background,
        "fo:border": style.border ? "0.74pt solid #000000" : undefined,
        "style:text-align-source": style.align ? "fix" : undefined,
      }) +
      (style.align
        ? xml("style:paragraph-properties", {
            "fo:text-align": { left: "start", center: "center", right: "end" }[style.align],
          })
        : "") + // prettier-ignore
      xml("style:text-properties", {
        "fo:font-weight": style.bold ? "bold" : undefined,
        "fo:font-style": style.italic ? "italic" : undefined,
        "style:text-underline-style": style.underline ? "solid" : undefined,
        "fo:color": style.color,
      });
    const format = formatName(style);
    const key = `${format ?? ""}${content}`;
    if (!styles.has(key))
      styles.set(
        key,
        xml("style:style", { "style:name": `ce${styles.size + 1}`, "style:family": "table-cell", "style:parent-style-name": "Default", "style:data-style-name": format }, content), // prettier-ignore
      );
    return `ce${[...styles.keys()].indexOf(key) + 1}`;
  };
  const columnName = (width: number) => {
    if (!columns.has(width))
      columns.set(
        width,
        xml("style:style", { "style:name": `co${columns.size + 1}`, "style:family": "table-column" }, xml("style:table-column-properties", { "style:column-width": toCm(width) })), // prettier-ignore
      );
    return `co${[...columns.keys()].indexOf(width) + 1}`;
  };

  const cellXml = (cell: Cell, value: Value): string => {
    const style = styleOf(cell);
    const { format } = style;
    const shown = display(value, style);
    const typed = ((): Record<string, string | number> => {
      if (typeof value === "string") return { "office:value-type": "string" };
      if (typeof value === "boolean") return { "office:value-type": "boolean", "office:boolean-value": String(value) };
      if (value === null || value instanceof CellError) return {};
      if (format === "time") return { "office:value-type": "time", "office:time-value": duration(value) };
      if (isDate(format)) return { "office:value-type": "date", "office:date-value": format === "date" ? isoOf(value).slice(0, 10) : isoOf(value) }; // prettier-ignore
      if (format === "percent") return { "office:value-type": "percentage", "office:value": value };
      if (format === "currency")
        return { "office:value-type": "currency", "office:currency": "USD", "office:value": value };
      return { "office:value-type": "float", "office:value": value };
    })();
    return xml(
      "table:table-cell",
      {
        "table:style-name": styleName(style),
        "table:formula": cell.raw[0] === "=" && format !== "text" ? toOpenFormula(cell.raw) : undefined,
        ...typed,
      },
      shown ? shown.split("\n").map((line) => xml("text:p", {}, escapeXml(line))).join("") : "", // prettier-ignore
    );
  };

  const tables = book.map((sheet, index) => {
    const area = usedArea(sheet);
    const last = Math.max(area.right, ...Object.keys(sheet.widths).map(Number));
    const cols = Array.from({ length: last + 1 }, (_, col) =>
      xml("table:table-column", { "table:style-name": columnName(sheet.widths[col] ?? DEFAULT_WIDTH) }),
    ).join("");
    const rows: string[] = [];
    let emptyRows = 0;
    for (let row = 0; row <= area.bottom; row++) {
      const cells: string[] = [];
      let gap = 0;
      for (let col = 0; col <= area.right; col++) {
        const cell = sheet.cells[cellName({ row, col })];
        if (!cell) {
          gap++;
          continue;
        }
        if (gap) cells.push(xml("table:table-cell", { "table:number-columns-repeated": gap }));
        gap = 0;
        cells.push(cellXml(cell, valueAt(index, { row, col })));
      }
      if (!cells.length) {
        emptyRows++;
        continue;
      }
      if (emptyRows)
        rows.push(xml("table:table-row", { "table:number-rows-repeated": emptyRows }, xml("table:table-cell")));
      emptyRows = 0;
      rows.push(xml("table:table-row", {}, cells.join("")));
    }
    return xml("table:table", { "table:name": sheet.name }, cols + (rows.join("") || xml("table:table-row", {}, xml("table:table-cell")))); // prettier-ignore
  });
  return packOdf(ODS_MIME, {
    "content.xml": part(
      "office:document-content",
      xml("office:automatic-styles", {}, [...columns.values(), ...formats.values(), ...styles.values()].join("")) +
        xml("office:body", {}, xml("office:spreadsheet", {}, tables.join(""))),
    ),
    "styles.xml": part(
      "office:document-styles",
      xml("office:styles", {}, xml("style:style", { "style:name": "Default", "style:family": "table-cell" }, xml("style:text-properties", { "fo:font-family": "'Liberation Sans'", "fo:font-size": "10pt" }))), // prettier-ignore
    ),
  });
}

/* ---------- Reading ---------- */

const FORMATS: Record<string, NumberFormat> = {
  "number:percentage-style": "percent",
  "number:currency-style": "currency",
  "number:date-style": "date",
  "number:time-style": "time",
  "number:text-style": "text",
};

function readStyle(styles: Styles, name: string | undefined): CellStyle {
  const chain = styles.chain("table-cell", name);
  if (!chain.length) return {};
  const cell = styles.properties(chain, "style:table-cell-properties");
  const text = styles.properties(chain, "style:text-properties");
  const align = styles.properties(chain, "style:paragraph-properties")["fo:text-align"];
  const dataName = chain.find((style) => style.attrs["style:data-style-name"])?.attrs["style:data-style-name"];
  let data = dataName ? styles.special.get(dataName) : undefined;
  // Formats with a condition keep the plain case in a style of its own.
  const mapped = elements(data, "style:map")[0]?.attrs["style:apply-style-name"];
  if (mapped) data = styles.special.get(mapped) ?? data;
  const number = elements(data, "number:number")[0]?.attrs;
  const places = number?.["number:decimal-places"];
  const hasTime = elements(data, "number:hours").length > 0;
  const format = data && (FORMATS[data.name] ?? (number?.["number:grouping"] === "true" ? "number" : undefined));
  const color = text["fo:color"];
  const background = cell["fo:background-color"];
  const border = cell["fo:border"] ?? cell["fo:border-bottom"];
  const style: CellStyle = {
    bold: text["fo:font-weight"] === "bold" || undefined,
    italic: text["fo:font-style"] === "italic" || undefined,
    underline: (!!text["style:text-underline-style"] && text["style:text-underline-style"] !== "none") || undefined,
    color: color && color !== "#000000" ? color : undefined,
    background: background && background !== "transparent" ? background : undefined,
    align: ({ start: "left", left: "left", center: "center", end: "right", right: "right" } as const)[align ?? ""],
    border: (!!border && border !== "none") || undefined,
    format: format === "date" && hasTime ? "datetime" : format,
    decimals: places !== undefined && data?.name !== "number:date-style" ? Number(places) : undefined,
  };
  return Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined)) as CellStyle;
}

function readCell(node: XmlNode, style: CellStyle): Cell | undefined {
  const { attrs } = node;
  const type = attrs["office:value-type"] ?? attrs["calcext:value-type"];
  const textOf = (child: XmlNode | string): string =>
    typeof child === "string" ? child : child.name === "text:s" ? " ".repeat(Number(child.attrs["text:c"] ?? 1)) : child.children.map(textOf).join(""); // prettier-ignore
  const text = elements(node, "text:p").map(textOf).join("\n");
  const make = (raw: string, format?: NumberFormat): Cell => {
    const own = format && !style.format ? { ...style, format } : style;
    return { raw, ...(Object.keys(own).length && { style: own }) };
  };
  if (attrs["table:formula"]) return make(fromOpenFormula(attrs["table:formula"]));
  if (type === "date") {
    const [day = "", time] = (attrs["office:date-value"] ?? "").split("T");
    const [year = 1900, month = 1, date = 1] = day.split("-").map(Number);
    if (!time || /^00:00:00/.test(time)) return make(day, "date");
    const [hours = 0, minutes = 0, seconds = 0] = time.split(":").map(parseFloat);
    return make(String(toSerial(year, month, date) + (hours * 3600 + minutes * 60 + seconds) / 86_400), "datetime");
  }
  if (type === "time") {
    const [, hours = 0, minutes = 0, seconds = 0] =
      attrs["office:time-value"]?.match(/PT(\d+)H(\d+)M([\d.]+)/)?.map(Number) ?? [];
    return make(String((hours * 3600 + minutes * 60 + seconds) / 86_400), "time");
  }
  if (type === "boolean") return make(attrs["office:boolean-value"]!.toUpperCase());
  if (attrs["office:value"] !== undefined)
    return make(
      attrs["office:value"],
      type === "percentage" ? "percent" : type === "currency" ? "currency" : undefined,
    );
  if (text) return make(style.format !== "text" && (text[0] === "=" || text[0] === "'" || typeof readInput(text).value !== "string") ? `'${text}` : text); // prettier-ignore
  return Object.keys(style).length ? make("") : undefined;
}

export async function readOds(blob: Blob): Promise<Book> {
  const { content, styles } = await unpackOdf(blob, ODS_MIME);
  const body = elements(elements(elements(content)[0], "office:body")[0], "office:spreadsheet")[0];
  const cache = new Map<string, CellStyle>();
  const styleFor = (name: string | undefined) => {
    if (!name) return {};
    if (!cache.has(name)) cache.set(name, readStyle(styles, name));
    return cache.get(name)!;
  };
  const inGroups = (node: XmlNode, name: string, groups: RegExp): XmlNode[] =>
    elements(node).flatMap((child) =>
      child.name === name ? [child] : groups.test(child.name) ? inGroups(child, name, groups) : [],
    );
  const book = elements(body, "table:table").map((table): Sheet => {
    const sheet = emptySheet(table.attrs["table:name"]);
    const defaults: (string | undefined)[] = [];
    for (const column of inGroups(table, "table:table-column", /^table:table-(header-)?column(s|-group)$/)) {
      const repeat = Math.min(COLS - defaults.length, Number(column.attrs["table:number-columns-repeated"] ?? 1));
      const layout = styles.properties(styles.chain("table-column", column.attrs["table:style-name"]), "style:table-column-properties"); // prettier-ignore
      const width = Math.round(toPx(layout["style:column-width"]) ?? DEFAULT_WIDTH);
      for (let count = 0; count < repeat; count++) {
        // LibreOffice's own default is 0.889 inch, 85 pixels.
        if (Math.abs(width - DEFAULT_WIDTH) > 1) sheet.widths[defaults.length] = width;
        defaults.push(column.attrs["table:default-cell-style-name"]);
      }
    }
    let row = 0;
    for (const line of inGroups(table, "table:table-row", /^table:table-(header-)?row(s|-group)$/)) {
      const rows = Number(line.attrs["table:number-rows-repeated"] ?? 1);
      let col = 0;
      for (const node of elements(line)) {
        const cols = Number(node.attrs["table:number-columns-repeated"] ?? 1);
        const isCell = node.name === "table:table-cell";
        const own = node.attrs["table:style-name"];
        const cell = isCell && (node.children.length || own || node.attrs["table:formula"]) ? readCell(node, styleFor(own ?? defaults[col])) : undefined; // prettier-ignore
        // Formatting that runs to the edge of the sheet is not worth a million cells.
        if (cell && (cell.raw ? rows * cols < 20_000 : rows * cols < 2_000))
          for (let y = row; y < Math.min(ROWS, row + rows); y++)
            for (let x = col; x < Math.min(COLS, col + cols); x++) sheet.cells[cellName({ row: y, col: x })] = cell;
        col += cols;
      }
      row += rows;
      if (row >= ROWS) break;
    }
    return sheet;
  });
  return book.length ? book : [emptySheet()];
}
