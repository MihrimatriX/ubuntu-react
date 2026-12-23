// "Show Apps": search, the workspace strip and a paged icon grid (page size from the viewport; wheel/←/→ or the
// dots change page). Like GNOME, apps in the dock are left out, and apps with a `folder` share one folder icon that
// opens in place. Right-click offers the dock's app menu, and dragging an icon onto the dock pins it. Typing searches like the Overview; Esc or a click on empty space closes it.
import { useEffect, useEffectEvent, useState, type ComponentProps, type ReactNode } from "react";
import type { AppDef } from "../apps/registry";
import { useApps, useOS } from "../os/store";
import { useViewport } from "../os/useDragResize";
import { appDragProps, appMenu } from "./Dock";
import { SearchField, SearchResults, WorkspaceStrip } from "./Overview";

const CELL = { w: 144, h: 148 };
type Item = AppDef | { folder: string; apps: AppDef[] };

const nameOf = (item: Item) => ("apps" in item ? item.folder : item.name);

/** Grid items in alphabetical order: folders first collect their apps, then sort among the rest by name. */
export function gridItems(apps: AppDef[], pinned: string[]): Item[] {
  const folders = new Map<string, AppDef[]>();
  const items: Item[] = [];
  for (const app of apps) {
    if (pinned.includes(app.id)) continue;
    if (app.folder) folders.set(app.folder, [...(folders.get(app.folder) ?? []), app]);
    else items.push(app);
  }
  for (const [folder, members] of folders) items.push({ folder, apps: members });
  return items.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}

function Tile({
  label,
  onClick,
  children,
  ...rest
}: { label: string; onClick: () => void; children: ReactNode } & Omit<ComponentProps<"button">, "onClick">) {
  return (
    <button
      {...rest}
      onClick={onClick}
      className="flex flex-col items-center justify-center gap-1.5 rounded-[18px] text-sm font-medium hover:bg-white/10 focus:bg-white/10"
      style={{ width: CELL.w, height: CELL.h }}
    >
      {children}
      <span className="max-w-full truncate px-2">{label}</span>
    </button>
  );
}

function AppTile({ app, onLaunch }: { app: AppDef; onLaunch: () => void }) {
  return (
    <Tile
      label={app.name}
      {...appDragProps(app.id)}
      onContextMenu={(e) => useOS.getState().openMenu(e, appMenu(app))}
      onClick={() => {
        onLaunch();
        useOS.getState().openApp(app.id);
      }}
    >
      <img src={app.icon} alt="" className="size-24" draggable={false} />
    </Tile>
  );
}

/** Mounted only while open, so every visit starts on the first page with an empty search. */
export function AppGrid() {
  return useOS((state) => state.overlay === "grid") ? <OpenAppGrid /> : null;
}

function OpenAppGrid() {
  const pinned = useOS((state) => state.settings.pinned);
  const items = gridItems(useApps(), pinned);
  const view = useViewport();
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const close = () => useOS.getState().setOverlay("none");
  const columns = Math.max(2, Math.min(8, Math.floor((view.w - 200) / CELL.w)));
  const rows = Math.max(1, Math.min(3, Math.floor((view.h - 320) / CELL.h)));
  const pages = Math.max(1, Math.ceil(items.length / (columns * rows)));
  const turn = (step: number) => setPage((current) => Math.min(pages - 1, Math.max(0, current + step)));
  const opened = items.find((item) => "apps" in item && item.folder === folder);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape") return folder ? setFolder(null) : query ? setQuery("") : close();
    if (!query && event.key === "ArrowRight") turn(1);
    if (!query && event.key === "ArrowLeft") turn(-1);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return (
    <div
      className="anim-pop absolute inset-x-0 bottom-0 top-8 z-[4000] flex flex-col gap-4 bg-[#1d1d1d] pt-4 text-white"
      onClick={(e) => e.target === e.currentTarget && close()}
      onWheel={(e) => turn(e.deltaY > 0 ? 1 : -1)}
    >
      <SearchField query={query} setQuery={setQuery} onDone={close} />
      {query ? (
        <SearchResults query={query} onDone={close} />
      ) : (
        <>
          <WorkspaceStrip />
          <div
            className="m-auto grid gap-2"
            // Every page has room for all its rows, so a short page still starts at the top.
            style={{
              gridTemplateColumns: `repeat(${columns}, ${CELL.w}px)`,
              gridTemplateRows: `repeat(${rows}, ${CELL.h}px)`,
            }}
            onClick={(e) => e.target === e.currentTarget && close()}
          >
            {items.slice(page * columns * rows, (page + 1) * columns * rows).map((item) =>
              "apps" in item ? (
                <Tile key={item.folder} label={item.folder} onClick={() => setFolder(item.folder)}>
                  <span className="grid size-24 grid-cols-2 place-items-center gap-1 rounded-[18px] bg-white/10 p-3">
                    {item.apps.slice(0, 4).map((app) => (
                      <img key={app.id} src={app.icon} alt="" className="size-8" draggable={false} />
                    ))}
                  </span>
                </Tile>
              ) : (
                <AppTile key={item.id} app={item} onLaunch={close} />
              ),
            )}
          </div>
          <div className="mb-10 flex h-2.5 justify-center gap-3">
            {pages > 1 &&
              Array.from({ length: pages }, (_, index) => (
                <button
                  key={index}
                  aria-label={`Page ${index + 1}`}
                  onClick={() => setPage(index)}
                  className={`size-2.5 rounded-full ${index === page ? "bg-white" : "bg-white/30"}`}
                />
              ))}
          </div>
        </>
      )}
      {opened && "apps" in opened && (
        <div
          className="absolute inset-0 grid place-items-center bg-black/40"
          onClick={(e) => e.target === e.currentTarget && setFolder(null)}
        >
          <div
            role="dialog"
            aria-label={opened.folder}
            className="anim-pop flex max-h-[80%] flex-col items-center gap-6 overflow-y-auto rounded-[32px] bg-[#303030] px-10 py-8 shadow-2xl"
          >
            <h2 className="text-2xl font-bold">{opened.folder}</h2>
            <div className="grid grid-cols-3 gap-2">
              {opened.apps.map((app) => (
                <AppTile key={app.id} app={app} onLaunch={close} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
