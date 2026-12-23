// GNOME To Do: tasks in lists, with notes, a due date and a star. The sidebar gathers them as Inbox, Next 7 Days and
// All; finished tasks stay at the end of their list until they are cleared.
import { useEffect, useRef, useState } from "react";
import { addDays } from "../../lib/events";
import { dayKey } from "../../lib/dates";
import { useOS } from "../../os/store";
import { CalendarIcon, Check, ChevronDown, List, Plus, Star, StarFilled, Trash2 } from "../../os/symbolic";
import { Inbox } from "../../os/symbolic-apps";
import { MainMenu, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { Dialog, HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";

export type Task = {
  id: number;
  /** The list it is in; none means the Inbox. */
  list?: number;
  title: string;
  notes: string;
  /** Local day, "YYYY-MM-DD". */
  due?: string;
  starred: boolean;
  done: boolean;
};
export type TaskList = { id: number; name: string; color: string };

const COLORS = ["#3584e4", "#2190a4", "#3a944a", "#c88800", "#ed5b00", "#e62d42", "#d56199", "#9141ac"];
const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Tasks",
    shortcuts: [
      ["Ctrl+N", "New task"],
      ["Enter", "Add the task"],
      ["Escape", "Close the task"],
    ],
  },
];

function dueLabel(due: string, today = dayKey(new Date())) {
  if (due === today) return "Today";
  if (due === addDays(today, 1)) return "Tomorrow";
  if (due === addDays(today, -1)) return "Yesterday";
  return new Date(`${due}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

type View = "inbox" | "week" | "all" | number;

export default function ToDo({ windowId }: AppProps) {
  const { todos, todoLists: lists } = useOS((state) => state.settings);
  const { setSetting, patchWindow } = useOS.getState();
  const [view, setView] = useState<View>("inbox");
  const [open, setOpen] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [naming, setNaming] = useState<{ id?: number; name: string } | null>(null);
  const entry = useRef<HTMLInputElement>(null);
  const today = dayKey(new Date());
  const list = lists.find(({ id }) => id === view);
  const title = list?.name ?? { inbox: "Inbox", week: "Next 7 Days", all: "All" }[view as "inbox" | "week" | "all"];

  useEffect(() => patchWindow(windowId, { title }), [windowId, title, patchWindow]);
  useEffect(() => entry.current?.focus(), [view]);

  const inView: Record<string, (task: Task) => boolean> = {
    inbox: (task) => !task.list,
    week: (task) => !!task.due && task.due <= addDays(today, 6),
    all: () => true,
  };
  const belongs = (task: Task, where: View) => (typeof where === "number" ? task.list === where : inView[where]!(task));
  const shown = todos
    .filter((task) => belongs(task, view))
    .sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        Number(b.starred) - Number(a.starred) ||
        (a.due ?? "9").localeCompare(b.due ?? "9") ||
        a.id - b.id,
    );
  const change = (id: number, patch: Partial<Task>) =>
    setSetting("todos", useOS.getState().settings.todos.map((task) => (task.id === id ? { ...task, ...patch } : task))); // prettier-ignore
  const add = () => {
    const name = text.trim();
    if (!name) return;
    const task: Task = {
      id: Date.now(),
      list: list?.id,
      title: name,
      notes: "",
      due: view === "week" ? today : undefined,
      starred: false,
      done: false,
    };
    setSetting("todos", [...todos, task]);
    setText("");
  };
  const removeTasks = (gone: (task: Task) => boolean, message: string) => {
    const before = todos;
    setSetting("todos", todos.filter((task) => !gone(task))); // prettier-ignore
    toast(windowId, message, { label: "Undo", run: () => setSetting("todos", before) });
  };
  const saveList = () => {
    const name = naming?.name.trim();
    if (!naming || !name) return;
    if (naming.id)
      setSetting("todoLists", lists.map((other) => (other.id === naming.id ? { ...other, name } : other))); // prettier-ignore
    else {
      const id = Date.now();
      setSetting("todoLists", [...lists, { id, name, color: COLORS[lists.length % COLORS.length]! }]);
      setView(id);
    }
    setNaming(null);
  };

  const row = (id: View, label: string, icon: React.ReactNode) => {
    const count = todos.filter((task) => !task.done && belongs(task, id)).length;
    return (
      <button
        key={id}
        aria-current={view === id}
        className={`flex h-9 w-full items-center gap-3 rounded-md px-3 text-left text-sm [&>svg]:size-4 ${view === id ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
        onClick={() => {
          setView(id);
          setOpen(null);
        }}
        onContextMenu={(event) => {
          if (typeof id !== "number") return;
          useOS.getState().openMenu(event, [
            { label: "Rename…", action: () => setNaming({ id, name: label }) },
            {
              label: "Delete",
              action: () => {
                setSetting("todoLists", lists.filter((other) => other.id !== id)); // prettier-ignore
                setSetting("todos", todos.filter((task) => task.list !== id)); // prettier-ignore
                if (view === id) setView("inbox");
              },
            },
          ]);
        }}
      >
        {icon}
        <span className="flex-1 truncate">{label}</span>
        {count > 0 && <span className="text-xs text-fg-dim">{count}</span>}
      </button>
    );
  };

  const finished = shown.filter((task) => task.done).length;
  return (
    <div
      className="relative flex h-full"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(null);
        else if (event.ctrlKey && event.key.toLowerCase() === "n") entry.current?.focus();
        else return;
        event.preventDefault();
      }}
    >
      <HeaderSlot windowId={windowId} side="sidebar">
        <span className="absolute inset-x-0 text-center text-sm font-bold">To Do</span>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="to-do"
        shortcuts={SHORTCUTS}
        items={[
          {
            label: "Clear Completed Tasks",
            disabled: !finished,
            action: () => removeTasks((task) => task.done && belongs(task, view), "Completed tasks cleared"),
          },
        ]}
      />
      <nav aria-label="Lists" className="flex w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto bg-sidebar p-2">
        {row("inbox", "Inbox", <Inbox />)}
        {row("week", "Next 7 Days", <CalendarIcon />)}
        {row("all", "All", <List />)}
        <hr className="my-2 border-line" />
        {lists.map(({ id, name, color }) =>
          row(id, name, <i className="size-4 rounded-full" style={{ background: color }} />),
        )}
        <button
          className="flex h-9 items-center gap-3 rounded-md px-3 text-sm hover:bg-hover"
          onClick={() => setNaming({ name: "" })}
        >
          <Plus className="size-4" /> New List
        </button>
      </nav>
      <section className="min-w-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-[640px]">
          <h2 className="mb-4 text-2xl font-bold" style={{ color: list?.color }}>
            {title}
          </h2>
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-view">
            {shown.map((task) => (
              <article key={task.id} aria-label={task.title}>
                <div className="flex items-center gap-3 px-3 py-2">
                  <button
                    role="checkbox"
                    aria-checked={task.done}
                    aria-label={`Complete ${task.title}`}
                    className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${task.done ? "border-accent bg-accent text-white" : "border-fg/40 hover:border-accent"}`}
                    onClick={() => change(task.id, { done: !task.done })}
                  >
                    {task.done && <Check className="size-3" />}
                  </button>
                  <input
                    aria-label="Title"
                    className={`min-w-0 flex-1 bg-transparent py-1 text-sm outline-none ${task.done ? "text-fg-dim line-through" : ""}`}
                    value={task.title}
                    onChange={(event) => change(task.id, { title: event.target.value })}
                    onFocus={() => setOpen(task.id)}
                  />
                  {task.due && (
                    <span
                      className={`text-xs ${task.due < today && !task.done ? "font-bold text-[#c01c28]" : "text-fg-dim"}`}
                    >
                      {dueLabel(task.due)}
                    </span>
                  )}
                  <button
                    aria-label={task.starred ? "Not important" : "Important"}
                    aria-pressed={task.starred}
                    className={task.starred ? "text-accent" : "text-fg-dim hover:text-fg"}
                    onClick={() => change(task.id, { starred: !task.starred })}
                  >
                    {task.starred ? <StarFilled /> : <Star />}
                  </button>
                  <button
                    aria-label="Details"
                    aria-expanded={open === task.id}
                    onClick={() => setOpen(open === task.id ? null : task.id)}
                  >
                    <ChevronDown
                      className={`text-fg-dim transition-transform ${open === task.id ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>
                {open === task.id && (
                  <div className="flex flex-col gap-3 bg-hover/50 px-11 py-3 text-sm">
                    <textarea
                      aria-label="Notes"
                      placeholder="Notes"
                      rows={3}
                      className="field !h-auto resize-none py-2"
                      value={task.notes}
                      onChange={(event) => change(task.id, { notes: event.target.value })}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-2">
                        Due
                        <input
                          type="date"
                          className="field"
                          value={task.due ?? ""}
                          onChange={(event) => change(task.id, { due: event.target.value || undefined })}
                        />
                      </label>
                      <label className="flex items-center gap-2">
                        List
                        <select
                          className="field"
                          value={task.list ?? ""}
                          onChange={(event) => change(task.id, { list: Number(event.target.value) || undefined })}
                        >
                          <option value="">Inbox</option>
                          {lists.map(({ id, name }) => (
                            <option key={id} value={id}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        aria-label="Delete Task"
                        className="btn btn-flat ml-auto text-[#c01c28]"
                        onClick={() => removeTasks((other) => other.id === task.id, "Task deleted")}
                      >
                        <Trash2 /> Delete
                      </button>
                    </div>
                  </div>
                )}
              </article>
            ))}
            <div className="flex items-center gap-3 px-3 py-2">
              <Plus className="size-5 shrink-0 p-0.5 text-fg-dim" />
              <input
                ref={entry}
                aria-label="New Task"
                placeholder="New task…"
                className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none"
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && add()}
              />
              <button className="btn" disabled={!text.trim()} onClick={add}>
                Add
              </button>
            </div>
          </div>
          {!shown.length && (
            <div className="mt-10 h-64">
              <StatusPage compact icon={<Check />} title="No More Tasks Left" description="Nothing else to do here" />
            </div>
          )}
        </div>
      </section>
      {naming && (
        <Dialog
          title={naming.id ? "Rename List" : "New List"}
          onCancel={() => setNaming(null)}
          actions={[
            { label: naming.id ? "Rename" : "Create", style: "accent", disabled: !naming.name.trim(), run: saveList },
          ]}
        >
          <input
            autoFocus
            aria-label="List name"
            className="field w-full"
            value={naming.name}
            onChange={(event) => setNaming({ ...naming, name: event.target.value })}
          />
        </Dialog>
      )}
    </div>
  );
}
