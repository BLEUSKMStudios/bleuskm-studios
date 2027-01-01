import test from "node:test";
import assert from "node:assert/strict";
import { chatFileType, groupChannels, isMessagesOnly, isPushEndpoint, mentionedIn, pieces, pushPayload, type Channel, type Person } from "./rules.ts";

const people = [{ id: "a", name: "Ana" }, { id: "b", name: "Ana Maria" }, { id: "c", name: "J. (Jo) Lee" }] as Person[];

test("chat: cast, crew and network members use Messages only", () => {
  for (const r of ["cast", "crew", "network"]) assert.ok(isMessagesOnly(r), r);
  for (const r of ["owner", "coordinator", "team", null, undefined]) assert.ok(!isMessagesOnly(r), String(r));
});
test("chat: mentions match the longest name, and @everyone", () => {
  assert.deepEqual(mentionedIn("hi @Ana Maria", people), { ids: ["b"], all: false });
  assert.deepEqual(mentionedIn("@Ana and @everyone", people), { ids: ["a"], all: true });
  assert.equal(mentionedIn("me@everyone.com", people).all, false);
});
test("chat: a message splits into text, links and mentions, and only web links become links", () => {
  assert.deepEqual(pieces("See https://x.test/a. ok @J. (Jo) Lee", ["J. (Jo) Lee"]), [
    { t: "text", v: "See " }, { t: "link", v: "https://x.test/a" }, { t: "text", v: ". ok " }, { t: "mention", v: "@J. (Jo) Lee" }]);
  assert.deepEqual(pieces("javascript:alert(1) <b>x</b>", []), [{ t: "text", v: "javascript:alert(1) <b>x</b>" }]);
});
test("chat: files that can run or show as a web page are refused", () => {
  for (const f of ["a.exe", "a.html", "a.svg", "a.js", "a.pdf.exe", "noext"]) assert.equal(chatFileType(f), null, f);
  assert.equal(chatFileType("Call Sheet.PDF"), "application/pdf");
});
test("chat: notifications only go to real push services", () => {
  for (const u of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/x"]) assert.ok(isPushEndpoint(u), u);
  for (const u of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://169.254.169.254/", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "x", null]) assert.ok(!isPushEndpoint(u), String(u));
});
test("chat: what a notification says", () => {
  const m = { id: "m", channel_id: "c", parent_id: null, author: "Mel", body: "Call is 6:30", urgent: false, ack_required: false, files: [] };
  const c = { kind: "production" as const, name: "General", production: "LMLT" };
  assert.deepEqual(pushPayload(m, c), { title: "LMLT · General", body: "Mel: Call is 6:30", url: "/messages/c/c", tag: "c" });
  assert.deepEqual(pushPayload(m, { kind: "dm", name: "Mel", production: null }).title, "Mel");
  assert.equal(pushPayload({ ...m, urgent: true }, c).title, "Urgent");
  assert.equal(pushPayload({ ...m, body: "x".repeat(500) }, c).body.length, 178);
});
test("chat: the list groups studio channels, each production, then conversations", () => {
  const ch = (id: string, kind: Channel["kind"], production: string | null, at: string | null = null) => ({ id, kind, name: id, production_id: production, production, last_message_at: at }) as Channel;
  const g = groupChannels([ch("b", "production", "B"), ch("s", "team", null), ch("old", "dm", null, "2027-01-01"), ch("new", "dm", null, "2027-01-02"), ch("a", "production", "A")]);
  assert.deepEqual(g.map((x) => [x.label, x.channels.map((c) => c.id)]), [["Studio", ["s"]], ["A", ["a"]], ["B", ["b"]], ["Direct messages", ["new", "old"]]]);
});
