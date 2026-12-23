// Thunderbird's mail, kept on this desktop: folders, replies and forwards, and what happens to a sent message. There
// is no mail server behind it, so only mail to the own address arrives; the rest comes back undelivered.
export type Folder = "inbox" | "drafts" | "sent" | "archives" | "junk" | "trash";
export type Person = { name: string; address: string };
export type Mail = {
  id: number;
  folder: Folder;
  from: Person;
  to: string;
  cc?: string;
  subject: string;
  body: string;
  time: number;
  read: boolean;
  starred: boolean;
};
export type Draft = Pick<Mail, "to" | "cc" | "subject" | "body"> & { id?: number };

export const FOLDERS: Record<Folder, string> = {
  inbox: "Inbox",
  drafts: "Drafts",
  sent: "Sent",
  archives: "Archives",
  junk: "Junk",
  trash: "Trash",
};
export const ME: Person = { name: "Ubuntu", address: "ubuntu@localhost" };
export const showPerson = ({ name, address }: Person) => (name ? `${name} <${address}>` : address);

/** "Ann <ann@example.com>, bob@example.com" → the addresses in it. */
export const addressesIn = (list: string) =>
  list
    .split(/[,;]/)
    .map((part) => (part.match(/<([^>]+)>/)?.[1] ?? part).trim())
    .filter(Boolean);
export const validRecipients = (list: string) => {
  const all = addressesIn(list);
  return all.length > 0 && all.every((address) => /^[^\s@]+@[^\s@]+$/.test(address));
};

const HOUR = 3_600_000;
/** What waits in a new inbox. */
export function firstMails(now = Date.now()): Mail[] {
  const mail = (id: number, hoursAgo: number, from: Person, subject: string, body: string, read = false): Mail => ({
    id,
    folder: "inbox",
    from,
    to: showPerson(ME),
    subject,
    body,
    time: now - hoursAgo * HOUR,
    read,
    starred: false,
  });
  return [
    mail(
      3,
      0.2,
      { name: "Thunderbird", address: "welcome@localhost" },
      "Welcome to Thunderbird",
      `Hello!

This mailbox lives on your desktop only. Nothing you write here leaves the browser:

  * Mail to ${ME.address} arrives in your Inbox.
  * Mail to any other address comes back, because there is no mail server.

Press Ctrl+N to write a message, Ctrl+R to reply and A to archive.

Have fun!`,
    ),
    mail(
      2,
      5,
      { name: "Ubuntu Desktop", address: "desktop@localhost" },
      "Apps you may not have opened yet",
      `Hi,

a few things that are easy to miss:

  - LibreOffice Writer and Calc save real .odt and .ods files. Right-click one on the desktop and choose
    "Download to Your Computer" to open it elsewhere.
  - Weather and Maps show real data.
  - Rhythmbox plays internet radio without any music files.
  - More apps wait in the App Center: To Do, Sound Recorder and Quadrapassel.

Drag an app from the dock onto the desktop to put its icon there.`,
    ),
    mail(
      1,
      26,
      { name: "root", address: "root@localhost" },
      "Cron <root@ubuntu> test -x /usr/sbin/anacron",
      "Everything went well. This message was only sent because someone forgot to redirect the output.",
      true,
    ),
  ];
}

const quote = (mail: Mail) =>
  `\n\nOn ${new Date(mail.time).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" })}, ${mail.from.name || mail.from.address} wrote:\n${mail.body.replace(/^/gm, "> ").replace(/^> >/gm, ">>")}`;
const prefixed = (prefix: string, subject: string) =>
  subject.toLowerCase().startsWith(prefix.toLowerCase()) ? subject : `${prefix} ${subject}`;

export function replyTo(mail: Mail, all = false): Draft {
  // Answering your own mail goes to the people you wrote to.
  const to = mail.from.address === ME.address ? mail.to : showPerson(mail.from);
  const others = [...mail.to.split(","), ...(mail.cc ?? "").split(",")]
    .map((part) => part.trim())
    .filter((part) => part && !addressesIn(part).includes(ME.address) && part !== to);
  return { to, cc: all ? others.join(", ") : "", subject: prefixed("Re:", mail.subject), body: quote(mail) };
}
export const forward = (mail: Mail): Draft => ({
  to: "",
  subject: prefixed("Fwd:", mail.subject),
  body: `\n\n-------- Forwarded Message --------\nSubject: ${mail.subject}\nDate: ${new Date(mail.time).toLocaleString("en-US")}\nFrom: ${showPerson(mail.from)}\nTo: ${mail.to}\n\n${mail.body}`,
});

/** The copy in Sent, plus what arrives because of it. */
export function sendMail(draft: Draft, now = Date.now()): { sent: Mail; arrived: Mail[] } {
  const sent: Mail = { ...draft, id: now, folder: "sent", from: ME, time: now, read: true, starred: false };
  const all = addressesIn(`${draft.to},${draft.cc ?? ""}`);
  const failed = all.filter((address) => address.toLowerCase() !== ME.address);
  const arrived: Mail[] = [];
  if (failed.length < all.length) arrived.push({ ...sent, id: now + 1, folder: "inbox", read: false });
  if (failed.length)
    arrived.push({
      id: now + 2,
      folder: "inbox",
      from: { name: "Mail Delivery System", address: "mailer-daemon@localhost" },
      to: showPerson(ME),
      subject: "Undelivered Mail Returned to Sender",
      body: `This is the mail system at host ubuntu.

I'm sorry to have to inform you that your message could not
be delivered to one or more recipients:

${failed.map((address) => `<${address}>: this desktop has no connection to a mail server`).join("\n")}

-------- Your Message --------
Subject: ${draft.subject}

${draft.body}`,
      time: now,
      read: false,
      starred: false,
    });
  return { sent, arrived };
}
