// notify() banners: the newest toasts drop from the top center, below the clock, and expire after 5s (store timer). The same
// NoteCard renders entries in the calendar popover's notification list.
import { appForIcon } from "../apps/registry";
import { X } from "../os/symbolic";
import { useOS, type Note } from "../os/store";

const timeAgo = (time: number) => {
  const minutes = Math.floor((Date.now() - time) / 60_000);
  return minutes < 1 ? "Just now" : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
};

export function NoteCard({ note, onClose }: { note: Note; onClose: () => void }) {
  // Clicking a notification brings up the app that sent it.
  const app = appForIcon(note.icon);
  const activate = () => {
    if (!app) return;
    useOS.getState().activateApp(app.id);
    useOS.getState().setPanel("none");
    onClose();
  };
  return (
    <div
      className={`anim-drop relative flex gap-3 rounded-xl border border-line bg-card p-3 text-fg shadow-lg ${app ? "cursor-pointer" : ""}`}
      onClick={(event) => !(event.target as HTMLElement).closest("button") && activate()}
    >
      {note.icon && <img src={note.icon} alt="" className="size-8 shrink-0" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <b className="truncate text-sm">{note.title}</b>
          <span className="ml-auto shrink-0 text-xs text-fg-dim">{timeAgo(note.time)}</span>
        </div>
        {note.body && <p className="mt-0.5 line-clamp-3 text-sm">{note.body}</p>}
        {note.actions && (
          <div className="mt-2 flex gap-2">
            {note.actions.map(({ label, run }) => (
              <button
                key={label}
                className="rounded-md bg-hover px-3 py-1 text-sm hover:bg-fg/15"
                onClick={() => {
                  run();
                  onClose();
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        aria-label="Close notification"
        className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-popover shadow ring-1 ring-line hover:brightness-95"
        onClick={onClose}
      >
        <X className="size-3" />
      </button>
    </div>
  );
}

export function Notifications() {
  const toasts = useOS((state) => state.toasts);
  const notes = useOS((state) => state.notes);
  const dismiss = useOS((state) => state.dismissToast);
  const visible = notes.filter((note) => toasts.includes(note.id)).slice(0, 3);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed left-1/2 top-11 z-[8000] flex w-[min(34rem,95vw)] -translate-x-1/2 flex-col gap-2"
    >
      {visible.map((note) => (
        <div key={note.id} className="pointer-events-auto">
          <NoteCard note={note} onClose={() => dismiss(note.id)} />
        </div>
      ))}
    </div>
  );
}
