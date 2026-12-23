// Pages stored on this computer. A page cannot read files itself, so its style sheets, scripts and pictures are put into
// it before it is shown, and clicks on its links are sent to the browser window (see LocalPage).
import { contentBlob } from "../../os/blobs";
import { dirname, resolve, type Fs, type FsNode } from "../../os/fs";

const blobOf = ({ content = "", mime = "" }: FsNode) => contentBlob(content, mime);

async function dataUrl(node: FsNode): Promise<string> {
  const blob = await blobOf(node);
  return new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

/** The file a relative (or file:) address inside the page at `from` points to, or null for the web and anchors. */
export function localTarget(from: string, reference: string): string | null {
  if (/^file:\/\//i.test(reference)) return resolve("/", decodeURI(reference.slice(7)));
  if (!reference || /^([a-z][a-z\d+.-]*:|\/\/|#)/i.test(reference)) return null;
  return resolve(dirname(from), decodeURI(reference.replace(/[?#].*$/, "")));
}

/** Sends clicks on links to the window that shows the page. */
const LINKS = `addEventListener("click", (event) => {
  const link = event.target.closest?.("a[href]");
  const target = link?.getAttribute("href");
  if (!target || target.startsWith("#") || /^(javascript|mailto):/.test(target)) return;
  event.preventDefault();
  parent.postMessage({ type: "firefox-link", target, tab: event.ctrlKey || link.target === "_blank" }, "*");
});
addEventListener("auxclick", (event) => {
  const target = event.button === 1 && event.target.closest?.("a[href]")?.getAttribute("href");
  if (target) parent.postMessage({ type: "firefox-link", target, tab: true }, "*");
});`;

export async function preparePage(fs: Fs, path: string): Promise<{ title: string; html: string }> {
  const page = new DOMParser().parseFromString(await (await blobOf(fs[path]!)).text(), "text/html");
  const file = (element: Element, attribute: string) => {
    const target = localTarget(path, element.getAttribute(attribute) ?? "");
    return target && fs[target]?.type === "file" ? fs[target] : null;
  };
  const text = async (node: FsNode) => (await blobOf(node)).text();
  await Promise.all([
    ...[...page.querySelectorAll('link[rel~="stylesheet"]')].map(async (link) => {
      const node = file(link, "href");
      if (!node) return;
      const style = page.createElement("style");
      style.textContent = await text(node);
      link.replaceWith(style);
    }),
    ...[...page.querySelectorAll("script[src]")].map(async (script) => {
      const node = file(script, "src");
      if (!node) return;
      const code = await text(node);
      script.removeAttribute("src");
      script.textContent = code.replaceAll("</script", "<\\/script");
    }),
    ...[...page.querySelectorAll("img[src], source[src], video[src], audio[src]")].map(async (media) => {
      const node = file(media, "src");
      if (node) media.setAttribute("src", await dataUrl(node));
    }),
  ]);
  const links = page.createElement("script");
  links.textContent = LINKS;
  page.head.prepend(links);
  return { title: page.title.trim(), html: `<!doctype html>${page.documentElement.outerHTML}` };
}
