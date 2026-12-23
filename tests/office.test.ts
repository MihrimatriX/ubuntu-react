// The office apps without their windows: XML, formulas, changing a sheet, and .odt and .ods files there and back.
import { describe, expect, test } from "bun:test";
import { ODT_MIME } from "../src/lib/odf";
import { readOds, writeOds } from "../src/lib/ods";
import { plainText, readOdt, toHtml, writeOdt, type Block } from "../src/lib/odt";
import * as sheets from "../src/lib/sheet";
import { descendants, parseXml, xml } from "../src/lib/xml";
import { unzip } from "../src/lib/zip";

const sheet = (cells: Record<string, string>, name = "Sheet1"): sheets.Sheet => ({
  ...sheets.emptySheet(name),
  cells: Object.fromEntries(Object.entries(cells).map(([key, raw]) => [key, { raw }])),
});
const raws = (from: sheets.Sheet) => Object.fromEntries(Object.entries(from.cells).map(([key, { raw }]) => [key, raw]));

test("xml: entities, CDATA and comments; damaged files are refused", () => {
  const root = parseXml(`<?xml version="1.0"?><!-- x --><a b="1 &lt; 2" c='q"'>x &amp; &#x41;<d/><![CDATA[<e>]]></a>`);
  expect(root.children[0]).toEqual({ name: "a", attrs: { b: "1 < 2", c: 'q"' }, children: ["x & A", { name: "d", attrs: {}, children: [] }, "<e>"] }); // prettier-ignore
  expect(xml("t", { a: '"<', b: undefined }, "x")).toBe('<t a="&quot;&lt;">x</t>');
  expect(() => parseXml("<a><b></a>")).toThrow();
});

describe("formulas", () => {
  const book = [
    sheet({ A1: "1", A2: "2", A3: "3", A4: "x", A5: "0.1", A6: "0.2", B1: "apple", B2: "pear", B3: "apple pie", C1: "10%", C2: "$1,200", C3: "2026-12-23" }), // prettier-ignore
    sheet({ A1: "7", A2: "8" }, "My Sheet"),
  ];
  const result = (raw: string) => {
    const cell = { raw };
    const all = [{ ...book[0]!, cells: { ...book[0]!.cells, Z9: cell } }, book[1]!];
    return sheets.display(sheets.evaluator(all)(0, { row: 8, col: 25 }), sheets.styleOf(cell));
  };
  test.each([
    ["=SUM(A1:A4)", "6"],
    ["=SUM(A:A)", "Err:509"],
    ["=A5+A6", "0.3"],
    ["=-2^2", "4"],
    ["=2^3^2", "64"],
    ["=2+3*4%", "2.12"],
    ['=if(a1>5;"big";"small")', "small"],
    ['=COUNTIF(B1:B3;"apple*")', "2"],
    ['=COUNTIF(A1:A3;">=2")', "2"],
    ['=SUMIF(B1:B3;"apple";A1:A3)', "1"],
    ["=AVERAGE(A1:A3)*C2*C1", "240"],
    ["=INDEX(A1:B3;2;2)", "pear"],
    ['=MATCH("pear";B1:B3;0)', "2"],
    ["=VLOOKUP(2;A1:B3;2;0)", "pear"],
    ["=SUM('My Sheet'.A1:A2)", "15"],
    ['=YEAR(C3)&"/"&MONTH(C3)', "2026/12"],
    ["=DATE(2024;2;29)", "02/29/2024"],
    ["=EDATE(DATE(2024;1;31);1)", "02/29/2024"],
    ["=ROUND(2.345;2)", "2.35"],
    ["=MOD(-7;3)", "2"],
    ['=IFERROR(1/0;"none")', "none"],
    ['=TEXTJOIN(", ";TRUE();B1:B2)', "apple, pear"],
    ["=MEDIAN(A1:A3)=2", "TRUE"],
    ["=IF(TRUE;;2)", "0"],
  ])("%s is %s", (raw, expected) => expect(result(raw)).toBe(expected));
  test.each([
    ["=1/0", "#DIV/0!"],
    ["=FOO(1)", "#NAME?"],
    ['="a"+1', "#VALUE!"],
    ["=Z9+1", "Err:522"],
    ["=1+", "Err:509"],
    ["=Nowhere.A1", "#REF!"],
    ["=VLOOKUP(9;A1:B3;2;0)", "#N/A"],
    ["=SQRT(-1)", "Err:502"],
    ["=SUM(A1;1/0)", "#DIV/0!"],
  ])("%s gives %s", (raw, expected) => expect(result(raw)).toBe(expected));

  test("typing: capitals, closing brackets, and money stays money", () => {
    expect(sheets.tidyFormula("=sum(a1:$b$2")).toBe("=SUM(A1:$B$2)");
    expect(sheets.inheritedFormat("=C2*2", book[0]!)).toBe("currency");
    expect(sheets.inheritedFormat("=COUNT(C2)", book[0]!)).toBeUndefined();
    expect(sheets.readInput("1,234.5")).toEqual({ value: 1234.5, format: "number", decimals: 1 });
    expect(sheets.readInput("2026-02-30").value).toBe("2026-02-30");
    expect(sheets.readInput("'007").value).toBe("007");
  });
});

describe("changing a sheet", () => {
  const book = [
    sheet({ A1: "1", A2: "2", A3: "3", A4: "=SUM(A1:A3)", B1: "=A3*$A$1" }),
    sheet({ A1: "=Sheet1.A3", A2: "=SUM(Sheet1.A1:A3)" }, "Two"),
  ];
  test("formulas follow inserted and removed rows, in every sheet", () => {
    const [one, two] = sheets.resize(book, 0, "row", 1, 1);
    expect(raws(one!)).toEqual({ A1: "1", A3: "2", A4: "3", A5: "=SUM(A1:A4)", B1: "=A4*$A$1" });
    expect(raws(two!)).toEqual({ A1: "=Sheet1.A4", A2: "=SUM(Sheet1.A1:A4)" });
    const [less, other] = sheets.resize(book, 0, "row", 2, -1);
    expect(raws(less!)).toEqual({ A1: "1", A2: "2", A3: "=SUM(A1:A2)", B1: "=#REF!*$A$1" });
    expect(raws(other!)).toEqual({ A1: "=#REF!", A2: "=SUM(Sheet1.A1:A2)" });
  });
  test("copies shift references that are not fixed", () => {
    expect(sheets.shiftFormula('=A1+$B$2*C$3+Two.A1&"A1"', 1, 1)).toBe('=B2+$B$2*D$3+Two.B2&"A1"');
    expect(sheets.shiftFormula("=A1", -1, 0)).toBe("=#REF!");
  });
  test("sorting keeps rows together, empty cells last", () => {
    const table = [sheet({ A1: "b", B1: "2", A2: "a", B2: "10", A3: "c", A4: "d", B4: "1" })];
    const area = { top: 0, left: 0, bottom: 3, right: 1 };
    const names = (sorted: sheets.Sheet) => ["A1", "A2", "A3", "A4"].map((key) => sorted.cells[key]?.raw);
    expect(names(sheets.sortRows(table, 0, area, 1, false))).toEqual(["d", "b", "a", "c"]);
    expect(names(sheets.sortRows(table, 0, area, 1, true))).toEqual(["a", "b", "d", "c"]);
  });
  test("the fill handle counts on", () => {
    expect([1, 2].map((step) => sheets.fillValue(["1", "3"], step))).toEqual(["5", "7"]);
    expect(sheets.fillValue(["5"], -2)).toBe("3");
    expect(sheets.fillValue(["Sat"], 1)).toBe("Sun");
    expect(sheets.fillValue(["December"], 1)).toBe("January");
    expect(sheets.fillValue(["Item 09"], 1)).toBe("Item 10");
    expect(sheets.fillValue(["2026-12-31"], 1)).toBe("2027-01-01");
    expect([1, 2, 3].map((step) => sheets.fillValue(["x", "y"], step))).toEqual(["x", "y", "x"]);
  });
  test("comma-separated text, both ways", () => {
    expect(sheets.parseDelimited('a,"b ""q"", c",\r\n1,2,3\r\n')).toEqual([["a", 'b "q", c', ""], ["1", "2", "3"]]); // prettier-ignore
    expect(sheets.parseDelimited("a;b\n1,5;2")).toEqual([["a", "b"], ["1,5", "2"]]); // prettier-ignore
    expect(sheets.toDelimited([["a,b", 'q"'], ["1", ""]])).toBe('"a,b","q"""\n1,\n'); // prettier-ignore
  });
});

test("a spreadsheet survives .ods", async () => {
  const book: sheets.Book = [
    {
      name: "Data",
      widths: { 1: 140 },
      cells: {
        A1: { raw: "Name <&>", style: { bold: true, background: "#ffff00", border: true } },
        A2: { raw: "0.25", style: { format: "percent", decimals: 1 } },
        A3: { raw: "2026-12-23", style: { format: "date" } },
        A4: { raw: '=SUM(A2:A2)*2+IF(1;2;"a;b")' },
        C7: { raw: "'007" },
        E7: { raw: "5", style: { format: "currency", decimals: 2, align: "center", color: "#ff0000" } },
      },
    },
    { name: "My Sheet", widths: {}, cells: { A1: { raw: "=Data.A2" }, B3: { raw: "='My Sheet'.A1" } } },
  ];
  expect(await readOds(await writeOds(book))).toEqual(book);
});

describe("text documents", () => {
  const text = (value: string): Block => ({ kind: "p", tag: "p", runs: [{ text: value }] });
  const PIXEL =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const document: Block[] = [
    { kind: "p", tag: "h1", runs: [{ text: "Title & <co>" }] },
    { kind: "p", tag: "p", align: "justify", indent: 2, runs: [{ text: "a  b\tc\nd " }, { text: "bold", bold: true, color: "#c9211e", size: 18, font: "Ubuntu Sans" }, { text: "x", link: "https://ubuntu.com" }] }, // prettier-ignore
    {
      kind: "list",
      ordered: true,
      items: [[text("one"), { kind: "list", ordered: false, items: [[text("sub")]] }], [text("two")]],
    },
    { kind: "table", rows: [[[text("A")], [{ kind: "p", tag: "p", runs: [] }]]] },
    { kind: "p", tag: "p", pageBreak: true, runs: [{ image: PIXEL, width: 96, height: 48 }] },
  ];
  test("a document survives .odt, and the file names its type first", async () => {
    const file = await writeOdt(document);
    expect(await readOdt(file)).toEqual(document);
    const [first, ...rest] = await unzip(file);
    expect([first!.name, new TextDecoder().decode(first!.data)]).toEqual(["mimetype", ODT_MIME]);
    expect(rest.map(({ name }) => name)).toEqual([
      "content.xml",
      "styles.xml",
      "Pictures/1.png",
      "META-INF/manifest.xml",
    ]);
    // Uncompressed, so that other programs find the type at a fixed place.
    expect(new TextDecoder().decode((await file.arrayBuffer()).slice(38, 38 + ODT_MIME.length))).toBe(ODT_MIME);
    const content = parseXml(new TextDecoder().decode(rest[0]!.data));
    expect(descendants(content, "text:list-item")).toHaveLength(3);
  });
  test("the page gets no markup from the text or from links", () => {
    expect(toHtml(document)).toContain("<h1>Title &amp; &lt;co&gt;</h1>");
    expect(toHtml([{ kind: "p", tag: "p", runs: [{ text: "x", link: "javascript:alert(1)", color: 'red;"><script>' }] }])).not.toMatch(/javascript:|<script/); // prettier-ignore
    expect(plainText(document).split("\n").slice(0, 2)).toEqual(["Title & <co>", "a  b\tc"]);
  });
  test("other files are refused", async () => {
    expect(readOdt(new Blob(["no zip"]))).rejects.toThrow();
    expect(readOdt(await writeOds([sheets.emptySheet()]))).rejects.toThrow("Not a document of this kind");
  });
});
