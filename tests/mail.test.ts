// Thunderbird's mail: recipients, replies, and what comes back.
import { expect, test } from "bun:test";
import { addressesIn, firstMails, forward, ME, replyTo, sendMail, showPerson, validRecipients } from "../src/lib/mail";

test("recipients", () => {
  expect(addressesIn("Ann <ann@example.com>, bob@example.com; ")).toEqual(["ann@example.com", "bob@example.com"]);
  expect(validRecipients("Ann <ann@example.com>, bob@example.com")).toBe(true);
  expect(validRecipients("ann@example.com, bob")).toBe(false);
  expect(validRecipients("")).toBe(false);
});

test("replies quote the message and do not pile up prefixes", () => {
  const mail = { ...firstMails()[0]!, subject: "Re: Lunch", body: "one\n> two", to: `${showPerson(ME)}, carl@example.com`, cc: "dora@example.com" }; // prettier-ignore
  const reply = replyTo(mail);
  expect(reply).toMatchObject({ to: showPerson(mail.from), subject: "Re: Lunch", cc: "" });
  expect(reply.body).toContain("wrote:\n> one\n>> two");
  expect(replyTo(mail, true).cc).toBe("carl@example.com, dora@example.com");
  expect(forward(mail)).toMatchObject({ to: "", subject: "Fwd: Re: Lunch" });
});

test("only mail to this computer arrives; the rest is returned", () => {
  const draft = { to: `${ME.address}, ann@example.com`, subject: "Hi", body: "text" };
  const { sent, arrived } = sendMail(draft, 1000);
  expect(sent).toMatchObject({ folder: "sent", read: true, subject: "Hi" });
  expect(arrived.map(({ subject, folder, read }) => [subject, folder, read])).toEqual([
    ["Hi", "inbox", false],
    ["Undelivered Mail Returned to Sender", "inbox", false],
  ]);
  expect(arrived[1]!.body).toContain("<ann@example.com>");
  expect(new Set([sent, ...arrived].map(({ id }) => id)).size).toBe(3);
  expect(sendMail({ ...draft, to: ME.address }).arrived).toHaveLength(1);
});
