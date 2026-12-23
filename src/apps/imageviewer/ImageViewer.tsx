// Image Viewer (Loupe 46): the image on the window background with on-screen controls that appear while the
// pointer moves (previous/next at the sides; rotate and zoom at the bottom), an Image Properties sidebar
// (Alt+Enter), and Loupe's menu: Open, Open With, Print, Show in Folder, Copy, Set as Background, Move to Trash (with
// Undo). Zoom with the wheel or the keyboard, drag to pan, double-click toggles best fit and 100%, F11 fills the
// screen. Image files hold their URL or a stored blob; dropped ones from your computer are copied into ~/Pictures.
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Fullscreen,
  ImageIcon,
  Info,
  RotateCcw,
  RotateCw,
  Unfullscreen,
  ZoomIn,
  ZoomOut,
} from "../../os/symbolic";
import { contentUrl } from "../../os/blobs";
import { HOME, basename, dirname, list, trash } from "../../os/fs";
import { printPage } from "../../os/print";
import { useOS } from "../../os/store";
import { hasRealFiles, importDrop } from "../../os/transfer";
import { FilePicker } from "../../shell/FilePicker";
import { HeaderSlot } from "../../shell/chrome";
import { HeaderButton, MainMenu, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { undo, undoable } from "../files/undo";
import type { AppProps } from "../registry";
import { Properties } from "./properties";

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 20;
type View = { zoom: number | "fit"; x: number; y: number; rotation: number };
const FIT: View = { zoom: "fit", x: 0, y: 0, rotation: 0 };
const PICTURES = `${HOME}/Pictures`;

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "General",
    shortcuts: [
      ["Ctrl+O", "Open image"],
      ["Alt+Enter", "Image properties"],
      ["Ctrl+C", "Copy"],
      ["Ctrl+P", "Print"],
      ["Delete", "Move to trash"],
      ["Ctrl+F8", "Set as background"],
    ],
  },
  {
    title: "Navigation",
    shortcuts: [
      ["←", "Previous image"],
      ["→", "Next image"],
      ["Home", "First image"],
      ["End", "Last image"],
    ],
  },
  {
    title: "View",
    shortcuts: [
      ["Ctrl++", "Zoom in"],
      ["Ctrl+-", "Zoom out"],
      ["Ctrl+0", "Best fit"],
      ["1", "Original size"],
      ["F11", "Full screen"],
      ["R", "Rotate clockwise"],
      ["Shift+R", "Rotate counterclockwise"],
    ],
  },
];

const osd = "grid size-10 place-items-center rounded-full bg-black/60 text-white backdrop-blur hover:bg-black/75";

export default function ImageViewer({ windowId, filePath }: AppProps) {
  const fs = useOS((state) => state.fs);
  const [path, setPath] = useState(filePath ?? null);
  const [view, setView] = useState<View>(FIT);
  const [natural, setNatural] = useState({ w: 1, h: 1 });
  const [picking, setPicking] = useState(false);
  const [showProperties, setShowProperties] = useState(false);
  const [controls, setControls] = useState(false);
  /** The room for the image; best fit follows it as the window changes size. */
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [dropping, setDropping] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const node = path ? fs[path] : undefined;
  const full = useOS((state) => !!state.windows.find((win) => win.id === windowId)?.full);
  const setFull = (value: boolean) => useOS.getState().patchWindow(windowId, { full: value });
  const siblings = path
    ? list(fs, dirname(path))
        .map((name) => `${dirname(path)}/${name}`)
        .filter((p) => fs[p]?.mime?.startsWith("image/"))
    : [];
  const position = path ? siblings.indexOf(path) : -1;

  useEffect(() => {
    root.current?.focus();
  }, []);
  useEffect(() => {
    if (filePath) setPath(filePath);
  }, [filePath]);
  useEffect(() => {
    setView(FIT);
  }, [path]);
  useEffect(() => {
    useOS.getState().patchWindow(windowId, { title: path && node ? basename(path) : "Image Viewer" });
  }, [path, node, windowId]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setRoom({ w: entry!.contentRect.width, h: entry!.contentRect.height }),
    );
    observer.observe(stage.current!);
    return () => {
      observer.disconnect();
      clearTimeout(hideTimer.current);
    };
  }, []);
  // Back to the image (and its keyboard shortcuts) once the file chooser closes.
  useEffect(() => {
    if (!picking) root.current?.focus();
  }, [picking]);

  /** Loupe's on-screen controls show while the pointer moves and fade out after a moment. */
  const reveal = () => {
    setControls(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControls(false), 2000);
  };

  const fitZoom = () => {
    const sideways = Math.abs(view.rotation / 90) % 2 === 1;
    const [w, h] = sideways ? [natural.h, natural.w] : [natural.w, natural.h];
    return room.w ? Math.min(room.w / w, room.h / h, 1) : 1;
  };
  const zoom = view.zoom === "fit" ? fitZoom() : view.zoom;
  /** Zooms by `factor`, keeping the point under the cursor (relative to the stage center) fixed. */
  const zoomBy = (factor: number, at = { x: 0, y: 0 }) =>
    setView((current) => {
      const from = current.zoom === "fit" ? fitZoom() : current.zoom;
      const to = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, from * factor));
      const ratio = to / from;
      return { ...current, zoom: to, x: at.x - (at.x - current.x) * ratio, y: at.y - (at.y - current.y) * ratio };
    });
  const rotate = (degrees: number) => setView((current) => ({ ...current, rotation: current.rotation + degrees }));
  const cursor = (e: React.MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 };
  };
  const go = (index: number) => {
    const next = siblings[(index + siblings.length) % siblings.length];
    if (next) setPath(next);
  };

  function pan(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    const el = event.currentTarget;
    const start = { x: event.clientX - view.x, y: event.clientY - view.y };
    el.setPointerCapture(event.pointerId);
    el.onpointermove = (e) => setView((current) => ({ ...current, x: e.clientX - start.x, y: e.clientY - start.y }));
    el.onpointerup = () => {
      el.onpointermove = el.onpointerup = null;
    };
  }

  const moveToTrash = () => {
    if (!path || !node) return;
    const name = basename(path);
    const next = siblings.length > 1 ? siblings[(position + 1) % siblings.length]! : null;
    if (!undoable(() => useOS.getState().updateFs((current) => trash(current, path)))) return;
    setPath(next);
    toast(windowId, `“${name}” moved to trash`, {
      label: "Undo",
      run: () => {
        if (undo()) setPath(path);
        root.current?.focus();
      },
    });
  };

  const setAsBackground = () => {
    if (!node?.content) return;
    useOS.getState().setSetting("wallpaper", node.content);
    toast(windowId, "Set as background");
  };

  const copy = () => {
    if (!path) return;
    useOS.getState().setClipboard({ paths: [path], cut: false });
    toast(windowId, "Image copied to clipboard");
  };

  const showInFolder = () => path && useOS.getState().openApp("files", { filePath: dirname(path), newWindow: true });

  const print = () =>
    path &&
    node?.content &&
    printPage(basename(path), (page) =>
      Object.assign(page.createElement("img"), { src: contentUrl(node.content!), style: "max-width: 100%" }),
    );

  async function dropFiles(data: DataTransfer) {
    if (![...data.items].some((item) => item.type.startsWith("image/")))
      return toast(windowId, "Only image files can be opened");
    const paths = await importDrop(PICTURES, data);
    const first = paths.find((item) => useOS.getState().fs[item]?.mime?.startsWith("image/"));
    if (first) setPath(first);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (picking || (event.target as HTMLElement).closest("input, select, [role=alertdialog]")) return;
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const actions: [boolean, () => void][] = [
      [ctrl && key === "o", () => setPicking(true)],
      [event.altKey && key === "enter", () => setShowProperties((shown) => !shown)],
      [ctrl && key === "c", copy],
      [ctrl && key === "p", () => void print()],
      [event.key === "Escape" && full, () => setFull(false)],
      [event.key === "Delete", moveToTrash],
      [ctrl && event.key === "F8", setAsBackground],
      [event.key === "ArrowLeft" || event.key === "PageUp", () => go(position - 1)],
      [event.key === "ArrowRight" || event.key === "PageDown", () => go(position + 1)],
      [event.key === "Home", () => go(0)],
      [event.key === "End", () => go(siblings.length - 1)],
      [["+", "="].includes(event.key), () => zoomBy(1.25)],
      [event.key === "-", () => zoomBy(0.8)],
      [ctrl && event.key === "0", () => setView({ ...FIT, rotation: view.rotation })],
      [!ctrl && event.key === "1", () => setView({ ...view, zoom: 1, x: 0, y: 0 })],
      [key === "r" && (ctrl || !event.altKey), () => rotate(event.shiftKey ? -90 : 90)],
    ];
    const action = actions.find(([matches]) => matches);
    if (!action) return;
    event.preventDefault();
    action[1]();
  }

  const hasImage = Boolean(path && node?.content);

  return (
    <div
      ref={root}
      className="relative flex h-full bg-window text-fg outline-none"
      tabIndex={0}
      onKeyDown={onKeyDown}
      onDragOver={(event) => {
        if (!hasRealFiles(event.dataTransfer)) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setDropping(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        if (hasRealFiles(event.dataTransfer)) void dropFiles(event.dataTransfer);
      }}
    >
      <HeaderSlot windowId={windowId} side="end">
        {/* Always rendered so it keeps its place before the ☰ button. */}
        <HeaderButton
          label="Image Properties"
          active={showProperties && hasImage}
          disabled={!hasImage}
          onClick={() => setShowProperties((shown) => !shown)}
        >
          <Info />
        </HeaderButton>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="image-viewer"
        shortcuts={SHORTCUTS}
        items={[
          { label: "Open…", shortcut: "Ctrl+O", action: () => setPicking(true) },
          { label: "New Window", action: () => useOS.getState().openApp("image-viewer", { newWindow: true }) },
          { label: "Open With…", disabled: !hasImage, action: () => useOS.getState().setOpenWith(path) },
          { label: "Print…", shortcut: "Ctrl+P", disabled: !hasImage, action: () => void print() },
          "separator",
          { label: "Show in Folder", disabled: !hasImage, action: showInFolder },
          { label: "Copy", shortcut: "Ctrl+C", disabled: !hasImage, action: copy },
          { label: "Set as Background…", shortcut: "Ctrl+F8", disabled: !hasImage, action: setAsBackground },
          { label: "Move to Trash", shortcut: "Delete", disabled: !hasImage, action: moveToTrash },
        ]}
      />

      <div
        ref={stage}
        className={`relative min-w-0 flex-1 overflow-hidden ${hasImage ? "cursor-grab active:cursor-grabbing" : ""}`}
        onPointerDown={hasImage ? pan : undefined}
        onPointerMove={hasImage ? reveal : undefined}
        onPointerLeave={() => setControls(false)}
        onWheel={(e) => hasImage && zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, cursor(e))}
        onDoubleClick={(e) =>
          hasImage &&
          !(e.target as HTMLElement).closest("button") &&
          setView(view.zoom === "fit" ? { ...view, zoom: 1 } : FIT)
        }
      >
        {hasImage ? (
          <img
            src={contentUrl(node!.content!)}
            alt={basename(path!)}
            draggable={false}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
            className="absolute left-1/2 top-1/2 max-w-none select-none"
            style={{
              width: natural.w,
              height: natural.h,
              transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px)) rotate(${view.rotation}deg) scale(${zoom})`,
            }}
          />
        ) : (
          <StatusPage
            icon={<ImageIcon />}
            title={path ? "Could Not Load Image" : "View Images"}
            description={path ? "The file no longer exists" : "Drag and drop images here"}
          >
            <button className="btn btn-accent !h-10 !rounded-full px-6 font-bold" onClick={() => setPicking(true)}>
              <FolderOpen className="mr-2 inline size-4" />
              Open Files…
            </button>
          </StatusPage>
        )}

        {hasImage && (
          <div
            className={`transition-opacity duration-200 ${controls ? "opacity-100" : "pointer-events-none opacity-0"}`}
          >
            {siblings.length > 1 &&
              (["left", "right"] as const).map((side) => (
                <button
                  key={side}
                  aria-label={side === "left" ? "Previous Image" : "Next Image"}
                  title={side === "left" ? "Previous Image" : "Next Image"}
                  onClick={() => go(position + (side === "left" ? -1 : 1))}
                  className={`absolute top-1/2 -translate-y-1/2 ${osd} ${side === "left" ? "left-3" : "right-3"}`}
                >
                  {side === "left" ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
                </button>
              ))}
            <div className="absolute bottom-4 left-4 flex gap-2">
              <button aria-label="Rotate Left" title="Rotate Left" className={osd} onClick={() => rotate(-90)}>
                <RotateCcw className="size-4" />
              </button>
              <button aria-label="Rotate Right" title="Rotate Right" className={osd} onClick={() => rotate(90)}>
                <RotateCw className="size-4" />
              </button>
            </div>
            <div className="absolute bottom-4 right-4 flex items-center gap-2">
              <button aria-label="Zoom Out" title="Zoom Out" className={osd} onClick={() => zoomBy(0.8)}>
                <ZoomOut className="size-4" />
              </button>
              <button
                aria-label={view.zoom === "fit" ? "Original Size" : "Best Fit"}
                title={view.zoom === "fit" ? "Original Size" : "Best Fit"}
                className={`${osd} !w-auto px-3 text-sm font-bold tabular-nums`}
                onClick={() =>
                  setView(view.zoom === "fit" ? { ...view, zoom: 1, x: 0, y: 0 } : { ...FIT, rotation: view.rotation })
                }
              >
                {Math.round(zoom * 100)}%
              </button>
              <button aria-label="Zoom In" title="Zoom In" className={osd} onClick={() => zoomBy(1.25)}>
                <ZoomIn className="size-4" />
              </button>
              <button
                aria-label={full ? "Leave Full Screen" : "Full Screen"}
                title={full ? "Leave Full Screen" : "Full Screen"}
                className={osd}
                onClick={() => setFull(!full)}
              >
                {full ? <Unfullscreen className="size-4" /> : <Fullscreen className="size-4" />}
              </button>
            </div>
          </div>
        )}

        {dropping && (
          <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-xl border-2 border-dashed border-accent bg-accent/10 text-lg font-bold">
            Drop to open
          </div>
        )}
      </div>

      {showProperties && hasImage && (
        <Properties path={path!} node={node!} size={natural} onShowInFolder={showInFolder} />
      )}

      {picking && (
        <FilePicker
          mode="open"
          title="Open Image"
          initialDir={path ? dirname(path) : PICTURES}
          accept={(mime) => mime.startsWith("image/")}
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
