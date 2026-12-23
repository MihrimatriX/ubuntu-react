// Thunderbird 140: folders, the message list and the message side by side, with quick filters and search. Writing opens
// a window of its own, as it does there. The mail is local (see lib/mail.ts).
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  firstMails,
  FOLDERS,
  forward,
  ME,
  replyTo,
  sendMail,
  showPerson,
  validRecipients,
  type Draft,
  type Folder,
  type Mail,
} from "../../lib/mail";
import { ICONS } from "../../os/icons";
import { printPage } from "../../os/print";
import { notify, useOS, type MenuItem } from "../../os/store";
import { Star, StarFilled, Trash2 } from "../../os/symbolic";
import {
  Archive,
  Draft as DraftIcon,
  Forward,
  Inbox,
  Junk,
  MailNew,
  MailRead,
  MailUnread,
  Reply,
  ReplyAll,
  Send,
  Sent,
} from "../../os/symbolic-apps";
import { MainMenu, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { HeaderSlot, saveHandlers } from "../../shell/chrome";
import type { AppProps } from "../registry";

const FOLDER_ICONS: Record<Folder, typeof Inbox> = {
  inbox: Inbox,
  drafts: DraftIcon,
  sent: Sent,
  archives: Archive,
  junk: Junk,
  trash: Trash2,
};
const COMPOSE = "-compose";
const DELIVERY_MS = 1200;
const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Messages",
    shortcuts: [
      ["Ctrl+N", "New message"],
      ["Ctrl+R", "Reply"],
      ["Ctrl+Shift+R", "Reply all"],
      ["Ctrl+L", "Forward"],
      ["Delete", "Delete"],
      ["A", "Archive"],
      ["J", "Mark as junk"],
      ["M", "Mark as read or unread"],
      ["S", "Star"],
      ["F", "Next message"],
      ["B", "Previous message"],
      ["Ctrl+K", "Search"],
      ["Ctrl+P", "Print"],
    ],
  },
];

const currentMails = () => useOS.getState().settings.mails ?? firstMails();
const setMails = (change: (mails: Mail[]) => Mail[]) => useOS.getState().setSetting("mails", change(currentMails()));
const compose = (draft: Partial<Draft> = {}) =>
  useOS.getState().openApp("thunderbird", {
    newWindow: true,
    args: [COMPOSE, JSON.stringify({ to: "", subject: "", body: "", ...draft })],
  });

export default function Thunderbird({ windowId, args = [] }: AppProps) {
  return args[0] === COMPOSE ? <Compose windowId={windowId} text={args[1]!} /> : <Mailbox windowId={windowId} />;
}

function when(time: number, long = false) {
  const date = new Date(time);
  const hourCycle = useOS.getState().settings.clock24 ? "h23" : "h12";
  if (long) return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", hourCycle });
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hourCycle })
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Mailbox({ windowId }: { windowId: string }) {
  const stored = useOS((state) => state.settings.mails);
  const [initial] = useState(firstMails);
  const mails = stored ?? initial;
  const [folder, setFolder] = useState<Folder>("inbox");
  const [openId, setOpenId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"unread" | "starred" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = mails
    .filter((mail) => mail.folder === folder)
    .filter((mail) =>
      filter === "unread" ? !mail.read || mail.id === openId : filter === "starred" ? mail.starred : true,
    )
    .filter((mail) => {
      const text = `${mail.subject} ${showPerson(mail.from)} ${mail.to} ${mail.body}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => b.time - a.time);
  const open = shown.find(({ id }) => id === openId);
  const unread = (name: Folder) => mails.filter((mail) => mail.folder === name && !mail.read).length;

  // The first mails become the user's own as soon as the window opens, so that times and reads stick.
  useEffect(() => {
    if (!useOS.getState().settings.mails) setMails(() => initial);
    root.current?.focus();
  }, [initial]);
  const waiting = unread(folder);
  useEffect(() => {
    useOS
      .getState()
      .patchWindow(windowId, { title: `${FOLDERS[folder]}${waiting ? ` (${waiting})` : ""} - Mozilla Thunderbird` });
  }, [windowId, folder, waiting]);

  const patch = (id: number, change: Partial<Mail>) =>
    setMails((all) => all.map((mail) => (mail.id === id ? { ...mail, ...change } : mail)));
  const show = (mail: Mail | undefined) => {
    setOpenId(mail?.id ?? null);
    if (mail && !mail.read) patch(mail.id, { read: true });
  };
  /** Moves a mail and shows the one after it. */
  const moveTo = (mail: Mail, target: Folder) => {
    const at = shown.indexOf(mail);
    show(shown[at + 1] ?? shown[at - 1]);
    if (mail.folder === "trash" && target === "trash") setMails((all) => all.filter(({ id }) => id !== mail.id));
    else patch(mail.id, { folder: target });
    const before = mail;
    toast(windowId, target === "trash" ? "Message deleted" : `Message moved to ${FOLDERS[target]}`, {
      label: "Undo",
      run: () => setMails((all) => [...all.filter(({ id }) => id !== before.id), before]),
    });
  };
  const edit = (mail: Mail) =>
    compose({ id: mail.id, to: mail.to, cc: mail.cc, subject: mail.subject, body: mail.body });
  const print = (mail: Mail) =>
    printPage(mail.subject, (page) => {
      const box = page.createElement("article");
      const head = page.createElement("h2");
      head.textContent = mail.subject;
      const text = page.createElement("pre");
      text.style.cssText = "font: 12pt sans-serif; white-space: pre-wrap";
      text.textContent = `From: ${showPerson(mail.from)}\nTo: ${mail.to}\nDate: ${when(mail.time, true)}\n\n${mail.body}`;
      box.append(head, text);
      return box;
    });

  const mailMenu = (mail: Mail): MenuItem[] => [
    ...(mail.folder === "drafts" ? [{ label: "Edit Draft", action: () => edit(mail) }, "separator" as const] : []),
    { label: "Reply", action: () => compose(replyTo(mail)) },
    { label: "Reply All", action: () => compose(replyTo(mail, true)) },
    { label: "Forward", action: () => compose(forward(mail)) },
    "separator",
    { label: mail.read ? "Mark as Unread" : "Mark as Read", action: () => patch(mail.id, { read: !mail.read }) },
    { label: "Star", checked: mail.starred, action: () => patch(mail.id, { starred: !mail.starred }) },
    { label: mail.folder === "junk" ? "Mark as Not Junk" : "Mark as Junk", action: () => moveTo(mail, mail.folder === "junk" ? "inbox" : "junk") }, // prettier-ignore
    "separator",
    { label: "Archive", disabled: mail.folder === "archives", action: () => moveTo(mail, "archives") },
    {
      label: "Move To",
      items: (Object.keys(FOLDERS) as Folder[])
        .filter((name) => name !== mail.folder)
        .map((name) => ({ label: FOLDERS[name], action: () => moveTo(mail, name) })),
    },
    { label: "Print…", action: () => print(mail) },
    { label: mail.folder === "trash" ? "Delete Forever" : "Delete", action: () => moveTo(mail, "trash") },
  ];

  function onKeyDown(event: React.KeyboardEvent) {
    const key = event.key.toLowerCase();
    if ((event.target as HTMLElement).tagName === "INPUT" && !event.ctrlKey) return;
    const at = open ? shown.indexOf(open) : -1;
    const step = (by: number) => show(shown[Math.min(shown.length - 1, Math.max(0, at + by))]);
    if (event.ctrlKey && key === "n") compose();
    else if (event.ctrlKey && key === "k") search.current?.focus();
    else if (key === "f" || key === "arrowdown") step(1);
    else if (key === "b" || key === "arrowup") step(-1);
    else if (!open) return;
    else if (event.ctrlKey && key === "r") compose(replyTo(open, event.shiftKey));
    else if (event.ctrlKey && key === "l") compose(forward(open));
    else if (event.ctrlKey && key === "p") print(open);
    else if (event.ctrlKey) return;
    else if (key === "delete") moveTo(open, "trash");
    else if (key === "a" && open.folder !== "archives") moveTo(open, "archives");
    else if (key === "j") moveTo(open, open.folder === "junk" ? "inbox" : "junk");
    else if (key === "m") patch(open.id, { read: !open.read });
    else if (key === "s") patch(open.id, { starred: !open.starred });
    else return;
    event.preventDefault();
  }

  const action = (label: string, icon: React.ReactNode, run: () => void) => (
    <button className="btn !h-8 !text-xs" title={label} onClick={run}>
      {icon}
      <span className="hidden xl:inline">{label}</span>
    </button>
  );
  return (
    <div ref={root} tabIndex={-1} onKeyDown={onKeyDown} className="relative flex h-full text-sm outline-none">
      <HeaderSlot windowId={windowId} side="center">
        <input
          ref={search}
          type="search"
          aria-label="Search"
          placeholder="Search…  Ctrl+K"
          className="field w-[380px] max-w-full"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="thunderbird"
        shortcuts={SHORTCUTS}
        items={[
          { label: "New Message", shortcut: "Ctrl+N", action: () => compose() },
          {
            label: "Mark Folder as Read",
            disabled: !waiting,
            action: () =>
              setMails((all) => all.map((mail) => (mail.folder === folder ? { ...mail, read: true } : mail))),
          },
          {
            label: "Empty Trash",
            disabled: !mails.some((mail) => mail.folder === "trash"),
            action: () => setMails((all) => all.filter((mail) => mail.folder !== "trash")),
          },
        ]}
      />
      <nav aria-label="Folders" className="flex w-48 shrink-0 flex-col gap-0.5 overflow-y-auto bg-sidebar p-2">
        <button className="btn btn-accent mb-3 !h-9 font-bold" onClick={() => compose()}>
          <MailNew /> New Message
        </button>
        <h3 className="truncate px-2 pb-1 font-bold">{ME.address}</h3>
        {(Object.keys(FOLDERS) as Folder[]).map((name) => {
          const Icon = FOLDER_ICONS[name];
          const count = name === "drafts" ? mails.filter((mail) => mail.folder === name).length : unread(name);
          return (
            <button
              key={name}
              aria-current={folder === name}
              className={`flex h-8 items-center gap-2.5 rounded-md px-2 text-left ${folder === name ? "bg-fg/10" : "hover:bg-hover"} ${count ? "font-bold" : ""}`}
              onClick={() => {
                setFolder(name);
                setOpenId(null);
              }}
              onDragOver={(event) => event.dataTransfer.types.includes("application/x-mail") && event.preventDefault()}
              onDrop={(event) => {
                const mail = mails.find(({ id }) => id === Number(event.dataTransfer.getData("application/x-mail")));
                if (mail && mail.folder !== name) moveTo(mail, name);
              }}
            >
              <Icon className="size-4 shrink-0" />
              <span className="flex-1">{FOLDERS[name]}</span>
              {count > 0 && <span className="rounded-full bg-accent px-1.5 text-xs text-white">{count}</span>}
            </button>
          );
        })}
      </nav>
      <section className="flex w-[340px] shrink-0 flex-col border-r border-line bg-window">
        <header className="flex items-center gap-1.5 border-b border-line px-3 py-2">
          <h2 className="flex-1 font-bold">
            {FOLDERS[folder]}{" "}
            <span className="font-normal text-fg-dim">
              {shown.length} {shown.length === 1 ? "Message" : "Messages"}
            </span>
          </h2>
          {(["unread", "starred"] as const).map((name) => (
            <button
              key={name}
              aria-label={`Only ${name}`}
              title={`Only ${name}`}
              aria-pressed={filter === name}
              className={`btn btn-flat !h-7 !min-w-7 !px-1.5 ${filter === name ? "!bg-accent !text-white" : ""}`}
              onClick={() => setFilter(filter === name ? null : name)}
            >
              {name === "unread" ? <MailUnread /> : <Star />}
            </button>
          ))}
        </header>
        <div role="listbox" aria-label="Messages" className="min-h-0 flex-1 overflow-y-auto">
          {shown.map((mail) => (
            <div
              key={mail.id}
              role="option"
              aria-selected={mail.id === openId}
              draggable
              onDragStart={(event) => event.dataTransfer.setData("application/x-mail", String(mail.id))}
              className={`flex cursor-default gap-2 border-b border-line px-3 py-2 ${mail.id === openId ? "bg-accent/15" : "hover:bg-hover"}`}
              onClick={() => show(mail)}
              onDoubleClick={() => mail.folder === "drafts" && edit(mail)}
              onContextMenu={(event) => {
                show(mail);
                useOS.getState().openMenu(event, mailMenu(mail));
              }}
            >
              <i className={`mt-1.5 size-2 shrink-0 rounded-full ${mail.read ? "" : "bg-accent"}`} />
              <span className="min-w-0 flex-1">
                <span className="flex gap-2">
                  <span className={`flex-1 truncate ${mail.read ? "" : "font-bold"}`}>
                    {folder === "sent" || folder === "drafts"
                      ? mail.to || "(no recipient)"
                      : mail.from.name || mail.from.address}
                  </span>
                  <span className="text-xs text-fg-dim">{when(mail.time)}</span>
                </span>
                <span className={`block truncate ${mail.read ? "text-fg-dim" : "font-bold"}`}>
                  {mail.subject || "(no subject)"}
                </span>
              </span>
              <button
                aria-label="Star"
                aria-pressed={mail.starred}
                className={`self-end ${mail.starred ? "text-[#e5a50a]" : "text-fg/25 hover:text-fg"}`}
                onClick={(event) => {
                  event.stopPropagation();
                  patch(mail.id, { starred: !mail.starred });
                }}
              >
                {mail.starred ? <StarFilled /> : <Star />}
              </button>
            </div>
          ))}
          {!shown.length && (
            <p className="p-8 text-center text-fg-dim">
              {query || filter ? "No messages found" : "This folder is empty"}
            </p>
          )}
        </div>
      </section>
      <section aria-label="Message" className="flex min-w-0 flex-1 flex-col bg-view">
        {open ? (
          <>
            <header className="border-b border-line px-5 py-3">
              <div className="mb-2 flex flex-wrap items-center justify-end gap-1.5">
                {open.folder === "drafts" ? (
                  action("Edit", <DraftIcon />, () => edit(open))
                ) : (
                  <>
                    {action("Reply", <Reply />, () => compose(replyTo(open)))}
                    {action("Reply All", <ReplyAll />, () => compose(replyTo(open, true)))}
                    {action("Forward", <Forward />, () => compose(forward(open)))}
                  </>
                )}
                {open.folder !== "archives" && action("Archive", <Archive />, () => moveTo(open, "archives"))}
                {action(open.folder === "junk" ? "Not Junk" : "Junk", <Junk />, () =>
                  moveTo(open, open.folder === "junk" ? "inbox" : "junk"),
                )}
                {action("Delete", <Trash2 />, () => moveTo(open, "trash"))}
              </div>
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent/20 text-lg font-bold text-accent">
                  {(open.from.name || open.from.address)[0]!.toUpperCase()}
                </span>
                <div className="min-w-0 flex-1 select-text">
                  <p className="truncate font-bold">{showPerson(open.from)}</p>
                  <p className="truncate text-xs text-fg-dim">
                    To {open.to}
                    {open.cc && `, Cc ${open.cc}`}
                  </p>
                </div>
                <time className="shrink-0 text-xs text-fg-dim">{when(open.time, true)}</time>
              </div>
              <h1 className="mt-2 select-text text-lg font-bold">{open.subject || "(no subject)"}</h1>
            </header>
            <Body text={open.body} />
          </>
        ) : (
          <StatusPage
            compact
            icon={waiting ? <MailUnread /> : <MailRead />}
            title={FOLDERS[folder]}
            description={waiting ? `${waiting} unread` : "Select a message to read it"}
          />
        )}
      </section>
    </div>
  );
}

/** Plain text with quoted lines in color and web addresses that open in Firefox. */
function Body({ text }: { text: string }) {
  return (
    <div className="min-h-0 flex-1 select-text overflow-y-auto whitespace-pre-wrap px-5 py-4 leading-relaxed">
      {text.split("\n").map((line, index) => {
        const depth = line.match(/^>+/)?.[0].length ?? 0;
        return (
          <span
            key={index}
            className={depth ? (depth % 2 ? "text-[#1a5fb4] dark:text-[#78aeed]" : "text-[#26a269]") : ""}
          >
            {line.split(/(https?:\/\/[^\s<>]+)/).map((part, at) =>
              at % 2 ? (
                <button
                  key={at}
                  className="text-accent underline"
                  onClick={() => useOS.getState().openApp("firefox", { args: [part] })}
                >
                  {part}
                </button>
              ) : (
                part
              ),
            )}
            {"\n"}
          </span>
        );
      })}
    </div>
  );
}

/** The composer window. Closing it with unsaved text asks, like the original, whether to keep a draft. */
function Compose({ windowId, text }: { windowId: string; text: string }) {
  const [draft] = useState(() => JSON.parse(text) as Draft);
  const [mail, setMail] = useState(draft);
  const [showCc, setShowCc] = useState(!!draft.cc);
  const body = useRef<HTMLTextAreaElement>(null);
  const to = useRef<HTMLInputElement>(null);
  const changed = JSON.stringify(mail) !== JSON.stringify(draft);
  const os = useOS.getState();

  useEffect(() => {
    if (!draft.to) return to.current?.focus();
    body.current?.focus();
    body.current?.setSelectionRange(0, 0);
  }, [draft]);
  useEffect(() => {
    useOS
      .getState()
      .patchWindow(windowId, { title: `Write: ${mail.subject || "(no subject)"} - Thunderbird`, dirty: changed });
  }, [windowId, mail.subject, changed]);

  const saveDraft = () => {
    const id = mail.id ?? Date.now();
    const saved: Mail = { ...mail, id, folder: "drafts", from: ME, time: Date.now(), read: true, starred: false };
    setMails((all) => [...all.filter((other) => other.id !== id), saved]);
    return true;
  };
  const onSave = useEffectEvent(saveDraft);
  useEffect(() => {
    saveHandlers.set(windowId, () => onSave());
    return () => void saveHandlers.delete(windowId);
  }, [windowId]);

  const ready = validRecipients([mail.to, mail.cc].filter(Boolean).join(","));
  const send = () => {
    if (!ready) return toast(windowId, "Enter a valid address first, such as ubuntu@localhost");
    const { sent, arrived } = sendMail(mail);
    setMails((all) => [...all.filter((other) => other.id !== mail.id), sent]);
    setTimeout(() => {
      setMails((all) => [...all, ...arrived]);
      for (const { from, subject } of arrived)
        notify({
          title: `${from.name} — ${subject}`,
          body: "New message in ubuntu@localhost",
          icon: ICONS.thunderbird,
          actions: [{ label: "Open", run: () => useOS.getState().activateApp("thunderbird") }],
        });
    }, DELIVERY_MS);
    os.closeWindow(windowId);
  };
  const line = (label: string, key: "to" | "cc" | "subject", ref?: React.Ref<HTMLInputElement>) => (
    <label className="flex items-center gap-3 border-b border-line px-4">
      <span className="w-16 text-right text-fg-dim">{label}</span>
      <input
        ref={ref}
        className="h-9 min-w-0 flex-1 bg-transparent outline-none"
        value={mail[key] ?? ""}
        onChange={(event) => setMail({ ...mail, [key]: event.target.value })}
      />
      {key === "to" && !showCc && (
        <button className="text-fg-dim hover:text-fg" onClick={() => setShowCc(true)}>
          Cc
        </button>
      )}
    </label>
  );
  return (
    <div
      className="relative flex h-full flex-col bg-view text-sm"
      onKeyDown={(event) => {
        if (!event.ctrlKey) return;
        if (event.key === "Enter") send();
        else if (event.key.toLowerCase() === "s") {
          saveDraft();
          toast(windowId, "Message saved in Drafts");
        } else return;
        event.preventDefault();
      }}
    >
      <HeaderSlot windowId={windowId}>
        <button className="btn btn-accent font-bold" onClick={send}>
          <Send /> Send
        </button>
        <button
          className="btn btn-flat"
          disabled={!changed}
          onClick={() => {
            saveDraft();
            os.closeWindow(windowId);
          }}
        >
          Save
        </button>
      </HeaderSlot>
      <p className="border-b border-line px-4 py-2">
        <span className="mr-3 inline-block w-16 text-right text-fg-dim">From</span>
        {showPerson(ME)}
      </p>
      {line("To", "to", to)}
      {showCc && line("Cc", "cc")}
      {line("Subject", "subject")}
      <textarea
        ref={body}
        aria-label="Message"
        className="min-h-0 flex-1 resize-none bg-transparent px-5 py-4 leading-relaxed outline-none"
        value={mail.body}
        onChange={(event) => setMail({ ...mail, body: event.target.value })}
      />
    </div>
  );
}
