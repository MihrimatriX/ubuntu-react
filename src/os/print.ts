// Printing through the browser's own dialog: the content goes into a hidden frame, so only it lands on the paper.
export function printPage(title: string, fill: (page: Document) => Node) {
  const frame = document.createElement("iframe");
  Object.assign(frame.style, { position: "fixed", width: "0", height: "0", border: "0" });
  document.body.append(frame);
  const page = frame.contentDocument!;
  page.title = title;
  page.body.append(fill(page));
  frame.contentWindow!.addEventListener("afterprint", () => frame.remove());
  // Pictures have to be decoded before they can be printed.
  void Promise.all([...page.images].map((image) => image.decode().catch(() => undefined))).then(() =>
    frame.contentWindow!.print(),
  );
}
