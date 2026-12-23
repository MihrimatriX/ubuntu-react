// Document Viewer (Evince 46): the PDF files in your home folder, and the open one. Pages are drawn by the browser's
// own PDF viewer, whose toolbar has the page number, zoom, search and thumbnails.
import { useEffect, useRef, useState } from "react";
import { contentUrl } from "../../os/blobs";
import { HOME, basename, dirname } from "../../os/fs";
import { ICONS } from "../../os/icons";
import { useOS } from "../../os/store";
import { ArrowLeft, FileText, FolderOpen } from "../../os/symbolic";
import { download, hasRealFiles, importDrop } from "../../os/transfer";
import { FilePicker } from "../../shell/FilePicker";
import { HeaderButton, MainMenu, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";

const PDF = "application/pdf";
const DOCUMENTS = `${HOME}/Documents`;
const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "General",
    shortcuts: [
      ["Ctrl+O", "Open document"],
      ["Ctrl+S", "Save a copy"],
      ["Ctrl+P", "Print"],
      ["F11", "Full screen"],
    ],
  },
];

export default function DocumentViewer({ windowId, filePath }: AppProps) {
  const fs = useOS((state) => state.fs);
  const [path, setPath] = useState(filePath ?? null);
  const [picking, setPicking] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const content = path ? fs[path]?.content : undefined;
  const documents = Object.keys(fs)
    .filter((item) => item.startsWith(`${HOME}/`) && !item.includes("/.") && fs[item]!.mime === PDF)
    .sort((a, b) => fs[b]!.mtime - fs[a]!.mtime);

  useEffect(() => {
    if (filePath) setPath(filePath);
  }, [filePath]);
  useEffect(() => {
    root.current?.focus();
    useOS.getState().patchWindow(windowId, { title: path ? basename(path) : "Document Viewer" });
  }, [path, windowId]);

  const save = () => path && void download([path]);
  const print = () => frame.current?.contentWindow?.print();
  const openDropped = (paths: string[]) => {
    const first = paths.find((item) => useOS.getState().fs[item]?.mime === PDF);
    if (first) setPath(first);
    else if (paths.length) toast(windowId, "Only PDF documents can be opened");
  };

  return (
    <div
      ref={root}
      tabIndex={0}
      className="relative h-full bg-view outline-none"
      onKeyDown={(event) => {
        const key = event.key.toLowerCase();
        if (event.key === "Escape" && path) useOS.getState().patchWindow(windowId, { full: false });
        else if (!event.ctrlKey) return;
        else if (key === "o") setPicking(true);
        else if (key === "s" && content) save();
        else if (key === "p" && content) print();
        else return;
        event.preventDefault();
      }}
      onDragOver={(event) => hasRealFiles(event.dataTransfer) && event.preventDefault()}
      onDrop={(event) => {
        if (!hasRealFiles(event.dataTransfer)) return;
        event.preventDefault();
        void importDrop(DOCUMENTS, event.dataTransfer).then(openDropped);
      }}
    >
      <HeaderSlot windowId={windowId}>
        {path ? (
          <HeaderButton label="Recent Documents" onClick={() => setPath(null)}>
            <ArrowLeft />
          </HeaderButton>
        ) : (
          <button className="btn btn-flat gap-2" onClick={() => setPicking(true)}>
            <FolderOpen className="size-4" />
            Open…
          </button>
        )}
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="document-viewer"
        shortcuts={SHORTCUTS}
        items={[
          { label: "Open…", shortcut: "Ctrl+O", action: () => setPicking(true) },
          { label: "Save a Copy…", shortcut: "Ctrl+S", disabled: !content, action: save },
          { label: "Print…", shortcut: "Ctrl+P", disabled: !content, action: print },
          "separator",
          {
            label: "Open Containing Folder",
            disabled: !path,
            action: () => useOS.getState().openApp("files", { filePath: dirname(path!), newWindow: true }),
          },
        ]}
      />
      {content ? (
        <iframe ref={frame} title={basename(path!)} src={contentUrl(content)} className="size-full border-0" />
      ) : path ? (
        <StatusPage icon={<FileText />} title="Unable to Open Document" description="The file no longer exists" />
      ) : documents.length ? (
        <ul className="grid h-full content-start grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-4 overflow-y-auto p-6">
          {documents.map((item) => (
            <li key={item}>
              <button
                title={item}
                className="flex w-full flex-col items-center gap-2 rounded-lg p-3 text-center text-sm hover:bg-hover"
                onClick={() => setPath(item)}
              >
                <img src={ICONS["pdf-file"]} alt="" className="size-20" />
                <span className="line-clamp-2 break-words">{basename(item)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <StatusPage
          icon={<FileText />}
          title="No Documents Found"
          description="PDF documents in your home folder appear here; you can also drop one"
        >
          <button className="btn btn-accent !h-10 !rounded-full px-6 font-bold" onClick={() => setPicking(true)}>
            Open…
          </button>
        </StatusPage>
      )}
      {picking && (
        <FilePicker
          mode="open"
          title="Open Document"
          initialDir={DOCUMENTS}
          accept={(mime) => mime === PDF}
          onCancel={() => setPicking(false)}
          onPick={(picked) => {
            setPicking(false);
            setPath(picked);
          }}
        />
      )}
    </div>
  );
}
