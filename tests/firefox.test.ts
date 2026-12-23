import { expect, test } from "bun:test";
import {
  HOME_URL,
  DEFAULT_BOOKMARKS,
  ENGINES,
  displayUrl,
  filePathOf,
  fileUrl,
  isBlocked,
  normalizeUrl,
  securityOf,
  suggest,
  zoomStep,
} from "../src/apps/firefox/url";
import { localTarget } from "../src/apps/firefox/local";
import { reorder } from "../src/shell/chrome";

const SEARCH_URL = ENGINES.duckduckgo!.url;

test("normalizeUrl: URLs, bare hosts and searches", () => {
  expect(normalizeUrl("")).toBe(HOME_URL);
  expect(normalizeUrl("https://example.com/a")).toBe("https://example.com/a");
  expect(normalizeUrl("example.com")).toBe("https://example.com");
  expect(normalizeUrl("en.wikipedia.org/wiki/Linux")).toBe("https://en.wikipedia.org/wiki/Linux");
  expect(normalizeUrl("localhost:3000")).toBe("https://localhost:3000");
  expect(normalizeUrl("ubuntu noble numbat")).toBe(`${SEARCH_URL}ubuntu%20noble%20numbat`);
  expect(normalizeUrl("linux")).toBe(`${SEARCH_URL}linux`);
});

test("isBlocked matches hosts, not substrings", () => {
  expect(isBlocked("https://www.google.com/search?q=x")).toBe(true);
  expect(isBlocked("https://github.com/ubuntu")).toBe(true);
  expect(isBlocked("https://html.duckduckgo.com/html/?q=x")).toBe(false);
  expect(isBlocked("https://en.wikipedia.org/wiki/GitHub")).toBe(false);
  expect(isBlocked("https://notgithub.com")).toBe(false);
});

test("identity box, trimmed address and zoom steps", () => {
  expect(securityOf(HOME_URL)).toBe("newtab");
  expect(securityOf("about:preferences")).toBe("internal");
  expect(securityOf("https://example.com")).toBe("secure");
  expect(securityOf("http://info.cern.ch")).toBe("insecure");
  expect(displayUrl("https://example.com/")).toBe("example.com");
  expect(displayUrl("https://en.wikipedia.org/wiki/Ubuntu")).toBe("en.wikipedia.org/wiki/Ubuntu");
  expect(displayUrl("http://info.cern.ch/")).toBe("info.cern.ch");
  expect(zoomStep(1, 1)).toBe(1.1);
  expect(zoomStep(1, -1)).toBe(0.9);
  expect(zoomStep(3, 1)).toBe(3);
  expect(zoomStep(0.3, -1)).toBe(0.3);
  expect(zoomStep(1.05, 1)).toBe(1.1);
});

test("reorder moves a tab to the drop index", () => {
  const tabs = [{ id: 1 }, { id: 2 }, { id: 3 }];
  expect(reorder(tabs, 1, 2).map((tab) => tab.id)).toEqual([2, 3, 1]);
  expect(reorder(tabs, 3, 0).map((tab) => tab.id)).toEqual([3, 1, 2]);
  expect(reorder(tabs, 2, 1)).toBe(tabs);
});

test("files have addresses, and links between local pages resolve to files", () => {
  expect(normalizeUrl("~/My Site/index.html")).toBe("file:///home/ubuntu/My%20Site/index.html");
  expect(filePathOf(fileUrl("/home/ubuntu/My Site/a.html"))).toBe("/home/ubuntu/My Site/a.html");
  expect(filePathOf("https://example.com")).toBeNull();
  expect(securityOf("file:///etc/hosts")).toBe("local");
  const page = "/home/ubuntu/site/index.html";
  expect(localTarget(page, "pages/about.html?x=1#top")).toBe("/home/ubuntu/site/pages/about.html");
  expect(localTarget(page, "../a%20b.css")).toBe("/home/ubuntu/a b.css");
  for (const web of ["https://example.com", "//cdn.example.com/x.js", "#top", "mailto:a@b.c"])
    expect(localTarget(page, web)).toBeNull();
});

test("the address bar suggests the typed text first, then tabs, bookmarks and history once each", () => {
  const history = [
    { title: "example.com", url: "https://example.com" },
    { title: "Wiki", url: "https://wiki.ubuntu.com" },
  ];
  const tabs = [{ id: 7, title: "example.com", url: "https://example.com" }];
  const options = { tabs, history, bookmarks: DEFAULT_BOOKMARKS, engine: "wikipedia" };
  expect(suggest("", options).map((row) => row.kind)).toEqual(["history", "history"]);
  expect(suggest("exam", options)).toEqual([
    { kind: "search", title: "exam", url: `${ENGINES.wikipedia!.url}exam` },
    { kind: "tab", title: "example.com", url: "https://example.com", tab: 7 },
  ]);
  expect(suggest("example.com", options)[0]).toMatchObject({ kind: "visit", url: "https://example.com" });
  expect(suggest("ubuntu wiki", options).map((row) => row.kind)).toEqual(["search", "bookmark", "bookmark"]);
});
