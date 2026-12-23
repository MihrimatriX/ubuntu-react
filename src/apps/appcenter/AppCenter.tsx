// Ubuntu's App Center: categories and Manage in the sidebar, app cards, and a detail page. Snaps (the registry's
// `optional` apps) really install and uninstall: they appear in and disappear from the dock, app grid and search,
// and the Terminal's `snap` command shares the same list. System apps can only be opened.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppCenter as Explore, Check, ChevronLeft, Games, Installed, Search, Utilities } from "../../os/symbolic";
import { useOS } from "../../os/store";
import { MainMenu, PrefGroup, PrefRow, StatusPage, toast } from "../../shell/adw";
import { Dialog, HeaderSlot } from "../../shell/chrome";
import { APPS, type AppDef, type AppProps } from "../registry";

type Page = "explore" | "games" | "utilities" | "manage";
const PAGES: { id: Page; label: string; icon: ReactNode }[] = [
  { id: "explore", label: "Explore", icon: <Explore /> },
  { id: "games", label: "Games", icon: <Games /> },
  { id: "utilities", label: "Utilities", icon: <Utilities /> },
  { id: "manage", label: "Manage", icon: <Installed /> },
];

const isGame = (app: AppDef) => app.keywords?.includes("game") ?? false;
const inPage: Record<Page, (app: AppDef, snaps: string[]) => boolean> = {
  explore: () => true,
  games: isGame,
  utilities: (app) => !isGame(app),
  manage: (app, snaps) => !app.optional || snaps.includes(app.id),
};
const INSTALL_MS = 1600;

/** Install → progress → Open. One place for the button, so cards and the detail page behave the same. */
function InstallButton({ app, progress, install }: { app: AppDef; progress?: number; install: () => void }) {
  const installed = useOS((state) => !app.optional || state.settings.snaps.includes(app.id));
  if (progress !== undefined)
    return (
      <span
        role="progressbar"
        aria-label={`Installing ${app.name}`}
        aria-valuenow={progress}
        className="h-1.5 w-24 overflow-hidden rounded-full bg-fg/15"
      >
        <span className="block h-full bg-accent transition-[width]" style={{ width: `${progress}%` }} />
      </span>
    );
  return installed ? (
    <button className="btn" onClick={() => useOS.getState().openApp(app.id)}>
      Open
    </button>
  ) : (
    <button className="btn btn-accent" onClick={install}>
      Install
    </button>
  );
}

const Publisher = ({ app }: { app: AppDef }) => (
  <span className="flex items-center gap-1 text-xs text-fg-dim">
    <span className="truncate">{app.about.developer}</span>
    <Check className="size-3 shrink-0 text-[#0e8420]" aria-label="Verified" />
  </span>
);

export default function AppCenter({ windowId, args }: AppProps) {
  const snaps = useOS((state) => state.settings.snaps);
  const [page, setPage] = useState<Page>("explore");
  const [detail, setDetail] = useState<string | null>(args?.[0] ?? null);
  const [query, setQuery] = useState("");
  const [installing, setInstalling] = useState<Record<string, number>>({});
  const [removing, setRemoving] = useState<AppDef | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setInterval>>());
  useEffect(() => () => timers.current.forEach(clearInterval), []);
  useEffect(() => {
    if (args?.[0]) setDetail(args[0]);
  }, [args]);

  const install = (app: AppDef) => {
    const started = Date.now();
    setInstalling((current) => ({ ...current, [app.id]: 0 }));
    const timer = setInterval(() => {
      const progress = Math.min(100, ((Date.now() - started) / INSTALL_MS) * 100);
      setInstalling((current) => ({ ...current, [app.id]: progress }));
      if (progress < 100) return;
      clearInterval(timer);
      timers.current.delete(timer);
      setInstalling((current) => {
        const rest = { ...current };
        delete rest[app.id];
        return rest;
      });
      useOS.getState().installSnap(app.id);
      toast(windowId, `${app.name} was installed`, { label: "Open", run: () => useOS.getState().openApp(app.id) });
    }, 80);
    timers.current.add(timer);
  };

  const needle = query.trim().toLowerCase();
  const shown = APPS.filter((app) =>
    needle
      ? `${app.name} ${app.description} ${app.keywords ?? ""}`.toLowerCase().includes(needle)
      : inPage[page](app, snaps),
  );
  // What can still be installed comes first; the rest of the list only opens.
  const toInstall = (item: AppDef) => Number(!!item.optional && !snaps.includes(item.id));
  shown.sort((a, b) => toInstall(b) - toInstall(a));
  const app = APPS.find((candidate) => candidate.id === detail);
  const button = (target: AppDef) => (
    <InstallButton app={target} progress={installing[target.id]} install={() => install(target)} />
  );

  return (
    <div className="flex h-full">
      <HeaderSlot windowId={windowId}>
        {app && (
          <button aria-label="Back" title="Back" className="btn btn-flat" onClick={() => setDetail(null)}>
            <ChevronLeft className="size-4" />
          </button>
        )}
      </HeaderSlot>
      <HeaderSlot windowId={windowId} side="center">
        <label className="flex h-8 w-80 items-center gap-2 rounded-md bg-hover px-2.5">
          <Search className="size-4 text-fg-dim" />
          <input
            value={query}
            aria-label="Search for apps"
            placeholder="Search for apps"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            onChange={(e) => {
              setQuery(e.target.value);
              setDetail(null);
            }}
          />
        </label>
      </HeaderSlot>
      <MainMenu windowId={windowId} appId="app-center" />
      <nav aria-label="Categories" className="flex w-52 shrink-0 flex-col gap-0.5 border-r border-line p-2">
        {PAGES.map(({ id, label, icon }) => (
          <button
            key={id}
            aria-current={!needle && page === id ? "page" : undefined}
            className={`flex h-10 items-center gap-3 rounded-md px-3 text-sm [&>svg]:size-4 ${id === "manage" ? "mt-auto" : ""} ${!needle && page === id ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
            onClick={() => {
              setPage(id);
              setQuery("");
              setDetail(null);
            }}
          >
            {icon}
            {label}
          </button>
        ))}
      </nav>
      <main className="min-w-0 flex-1 overflow-y-auto p-6">
        {app ? (
          <article className="mx-auto max-w-2xl">
            <header className="flex items-center gap-5">
              <img src={app.icon} alt="" className="size-24" />
              <div className="min-w-0 flex-1">
                <h2 className="text-2xl font-bold">{app.name}</h2>
                <Publisher app={app} />
              </div>
              <div className="flex items-center gap-2">
                {button(app)}
                {app.optional && snaps.includes(app.id) && (
                  <button className="btn" onClick={() => setRemoving(app)}>
                    Uninstall
                  </button>
                )}
              </div>
            </header>
            <p className="my-6 text-sm">{app.description}.</p>
            <PrefGroup title="Details">
              <PrefRow title="Version" suffix={<span className="text-sm text-fg-dim">{app.about.version}</span>} />
              <PrefRow
                title="Package"
                suffix={
                  <span className="text-sm text-fg-dim">{app.optional ? "Snap, latest/stable" : "System app"}</span>
                }
              />
              <PrefRow
                title="License"
                suffix={
                  <span className="text-right text-sm text-fg-dim">{app.about.license ?? "GPL-3.0-or-later"}</span>
                }
              />
              <PrefRow
                title="Website"
                onActivate={() => useOS.getState().openApp("firefox", { args: [app.about.website], newWindow: true })}
                suffix={<span className="truncate text-sm text-accent">{app.about.website}</span>}
              />
            </PrefGroup>
          </article>
        ) : shown.length ? (
          <>
            <h2 className="mb-4 text-xl font-bold">
              {needle ? `Results for “${query.trim()}”` : PAGES.find(({ id }) => id === page)!.label}
            </h2>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
              {shown.map((item) => (
                <li
                  key={item.id}
                  className="relative flex items-center gap-3 rounded-lg border border-line bg-card p-3 hover:bg-hover"
                >
                  <img src={item.icon} alt="" className="size-12" />
                  <div className="min-w-0 flex-1">
                    {/* The name's hit area covers the card; the action button sits above it. */}
                    <button
                      className="block max-w-full truncate text-sm font-bold after:absolute after:inset-0"
                      onClick={() => setDetail(item.id)}
                    >
                      {item.name}
                    </button>
                    <Publisher app={item} />
                    <p className="truncate text-xs">{item.description}</p>
                  </div>
                  <span className="relative">{button(item)}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <StatusPage compact icon={<Search />} title="No Results Found" description="Try a different search" />
        )}
      </main>
      {removing && (
        <Dialog
          title={`Uninstall ${removing.name}?`}
          body="The app and its shortcuts will be removed. You can install it again at any time."
          onCancel={() => setRemoving(null)}
          actions={[
            {
              label: "Uninstall",
              style: "danger",
              run: () => {
                useOS.getState().removeSnap(removing.id);
                toast(windowId, `${removing.name} was uninstalled`);
                setRemoving(null);
              },
            },
          ]}
        />
      )}
    </div>
  );
}
