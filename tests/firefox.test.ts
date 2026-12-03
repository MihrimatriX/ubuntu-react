import { expect, test } from "bun:test";
import {
  HOME_URL,
  SEARCH_URL,
  displayUrl,
  isBlocked,
  normalizeUrl,
  securityOf,
  zoomStep,
} from "../src/apps/firefox/url";
import { reorder } from "../src/shell/chrome";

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
