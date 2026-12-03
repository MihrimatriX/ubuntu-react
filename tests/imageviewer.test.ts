import { expect, test } from "bun:test";
import { dataUrlBytes, prettyLocation } from "../src/apps/imageviewer/properties";
import { formatBytes } from "../src/lib/units";

test("data: URL payload sizes", () => {
  expect(dataUrlBytes("data:image/png;base64,iVBORw0KGgo=")).toBe(8);
  expect(dataUrlBytes("data:image/svg+xml,%3Csvg%2F%3E")).toBe(6);
  expect(dataUrlBytes("data:image/svg+xml;charset=utf-8,<svg/>")).toBe(6);
  expect(dataUrlBytes("/wallpapers/aubergine.svg")).toBeNull();
});

test("locations under home read as ~", () => {
  expect(prettyLocation("/home/ubuntu/Pictures")).toBe("~/Pictures");
  expect(prettyLocation("/home/ubuntu")).toBe("~");
  expect(prettyLocation("/usr/share")).toBe("/usr/share");
  expect(formatBytes(503)).toBe("503 bytes");
});
