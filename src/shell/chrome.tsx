// Shared window-chrome building blocks used by apps: header-bar slots, alert dialogs, a crash boundary,
// the libadwaita segmented switcher (Calculator, System Monitor, Clocks) and a closable tab strip
// (Terminal, Text Editor, Firefox). The rest of libadwaita (Main Menu, About, toasts, status pages,
// preference rows) lives in adw.tsx.
import { Component, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useOS, type MenuItem } from "../os/store";
import { Plus, X } from "../os/symbolic";

/** Save callbacks registered by apps with unsaved state, used by the close-confirmation dialog. */
export const saveHandlers = new Map<string, () => boolean>();

/**
 * Portals app widgets into the header bar; content in the "center" slot replaces the window title. The
 * "sidebar" slot exists only for apps that declare `sidebarWidth` (split header).
 */
export function HeaderSlot({
  windowId,
  side = "start",
  children,
}: {
  windowId: string;
  side?: "start" | "center" | "end" | "sidebar";
  children: ReactNode;
}) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setTarget(document.getElementById(`hdr-${side}-${windowId}`));
  }, [windowId, side]);
  return target ? createPortal(children, target) : null;
}

type Action = { label: string; style?: "danger" | "accent"; run: () => void; disabled?: boolean };

/**
 * Libadwaita 1.5 AdwAlertDialog, modal over its window: heading, body, optional extra content (an entry,
 * a list) and a row of rounded responses. Cancel (or Esc) dismisses; Enter runs the last enabled action.
 */
export function Dialog({
  title,
  body,
  onCancel,
  actions,
  cancelLabel,
  children,
}: {
  title: string;
  body?: ReactNode;
  onCancel: () => void;
  actions: Action[];
  cancelLabel?: string;
  children?: ReactNode;
}) {
  const primary = actions.findLast((action) => !action.disabled);
  const box = useRef<HTMLDivElement>(null);
  // Extra content without a field of its own leaves the focus to the suggested response.
  useEffect(() => {
    if (!box.current?.contains(document.activeElement))
      [...box.current!.querySelectorAll<HTMLElement>("footer button:enabled")].at(-1)?.focus();
  }, []);
  return (
    <div
      className="absolute inset-0 z-50 grid place-items-center bg-black/40 p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        } else if (e.key === "Enter" && primary && (e.target as HTMLElement).tagName === "INPUT") {
          e.preventDefault();
          primary.run();
        }
      }}
    >
      <div
        ref={box}
        role="alertdialog"
        aria-label={title}
        className="anim-pop max-h-full w-full max-w-[372px] overflow-y-auto rounded-[14px] bg-popover px-6 pb-6 pt-8 text-center text-fg shadow-2xl"
      >
        <h3 className="text-xl font-bold leading-tight">{title}</h3>
        {body && <div className="mt-2.5 text-sm text-fg-dim">{body}</div>}
        {children && <div className="mt-4 text-left">{children}</div>}
        <footer className="mt-6 flex gap-3 [&>*]:flex-1 [&>*]:!h-10 [&>*]:!rounded-full">
          <button autoFocus={!children} className="btn" onClick={onCancel}>
            {cancelLabel ?? (actions.length ? "Cancel" : "Close")}
          </button>
          {actions.map((action) => (
            <button
              key={action.label}
              disabled={action.disabled}
              className={`btn font-bold ${action.style ? `btn-${action.style}` : ""}`}
              onClick={action.run}
            >
              {action.label}
            </button>
          ))}
        </footer>
      </div>
    </div>
  );
}

/** Keeps one crashing app from taking down the desktop: shows GNOME's "has stopped" sheet instead. */
export class AppErrorBoundary extends Component<
  { name: string; onClose: () => void; children: ReactNode },
  { error: Error | null }
> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <Dialog
        title={`“${this.props.name}” has stopped`}
        body={<code className="break-all text-xs">{this.state.error.message}</code>}
        onCancel={this.props.onClose}
        actions={[{ label: "Restart", style: "accent", run: () => this.setState({ error: null }) }]}
      />
    );
  }
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${checked ? "bg-accent" : "bg-fg/25"}`}
    >
      <span
        className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left] ${checked ? "left-[22px]" : "left-0.5"}`}
      />
    </button>
  );
}

/** A GtkScale: native range input (keyboard and a11y for free) drawn with Yaru's trough and knob. */
export function Range({
  value,
  min = 0,
  max = 100,
  step,
  label,
  onChange,
  className = "",
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  onChange: (value: number) => void;
  className?: string;
}) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      className={`range ${className}`}
      style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex rounded-md bg-hover p-0.5 text-sm">
      {(Object.keys(options) as T[]).map((key) => (
        <button
          key={key}
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={`whitespace-nowrap rounded px-3 py-1 ${value === key ? "bg-view font-bold shadow" : "hover:bg-hover"}`}
        >
          {options[key]}
        </button>
      ))}
    </div>
  );
}

type TabProps<T> = {
  tabs: T[];
  active: number;
  title: (tab: T) => ReactNode;
  icon?: (tab: T) => ReactNode;
  onSelect: (id: number) => void;
  onClose: (id: number) => void;
  onAdd?: () => void;
  /** Enables drag-and-drop reordering: called with the dragged tab and the index it was dropped at. */
  onMove?: (id: number, toIndex: number) => void;
  /** Right-click menu of a tab. */
  menu?: (tab: T) => MenuItem[];
  className?: string;
};

export function TabStrip<T extends { id: number }>({
  tabs,
  active,
  title,
  icon,
  onSelect,
  onClose,
  onAdd,
  onMove,
  menu,
  className = "",
}: TabProps<T>) {
  const [dragging, setDragging] = useState<number | null>(null);
  return (
    <div role="tablist" className={`flex min-w-0 items-center gap-1 ${className}`}>
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          role="tab"
          aria-selected={tab.id === active}
          tabIndex={0}
          draggable={Boolean(onMove) && tabs.length > 1}
          data-grip={tabs.length === 1 || undefined}
          onDragStart={(e) => {
            e.dataTransfer.setData("application/x-tab", String(tab.id));
            e.dataTransfer.effectAllowed = "move";
            setDragging(tab.id);
          }}
          onDragEnd={() => setDragging(null)}
          onDragOver={(e) => {
            if (dragging === null || dragging === tab.id) return;
            e.preventDefault();
            onMove?.(dragging, index);
          }}
          onDrop={(e) => e.preventDefault()}
          onClick={() => onSelect(tab.id)}
          onKeyDown={(e) => e.key === "Enter" && onSelect(tab.id)}
          onAuxClick={(e) => e.button === 1 && onClose(tab.id)}
          onContextMenu={(e) => menu && useOS.getState().openMenu(e, menu(tab))}
          className={`flex h-8 min-w-0 max-w-56 flex-1 items-center gap-2 rounded-md px-2 text-sm ${tab.id === active ? "bg-view font-bold shadow-sm" : "hover:bg-hover"} ${dragging === tab.id ? "opacity-60" : ""}`}
        >
          {icon?.(tab)}
          <span className="flex-1 truncate text-center">{title(tab)}</span>
          <button
            aria-label="Close Tab"
            className="rounded-full p-0.5 hover:bg-fg/15"
            onClick={(e) => {
              e.stopPropagation();
              onClose(tab.id);
            }}
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      {onAdd && (
        <button aria-label="New Tab" className="btn btn-flat shrink-0" onClick={onAdd}>
          <Plus className="size-4" />
        </button>
      )}
    </div>
  );
}

/** `list` with the item `id` moved to `toIndex` (for TabStrip's onMove). */
export function reorder<T extends { id: number }>(list: T[], id: number, toIndex: number): T[] {
  const from = list.findIndex((item) => item.id === id);
  if (from < 0 || from === toIndex) return list;
  const next = [...list];
  next.splice(toIndex, 0, ...next.splice(from, 1));
  return next;
}
