import test from "node:test";
import assert from "node:assert/strict";
import { homeFor, invitableRoles, invitationEmail, managesPeople, memberKind } from "./roles.ts";
import { navFor } from "./nav.ts";
import { isSharedMail } from "./comms.ts";
import { notReady, unfinished } from "./templates.ts";

test("roles: who may invite whom", () => {
  assert.deepEqual(invitableRoles("owner"), ["coordinator", "team", "cast", "crew", "network"]);
  assert.deepEqual(invitableRoles("coordinator"), ["cast", "crew", "network"]);
  for (const r of ["team", "cast", "crew", "network"] as const) { assert.deepEqual(invitableRoles(r), []); assert.equal(managesPeople(r), false); }
});

test("roles: where people land and how they join a production", () => {
  assert.equal(homeFor("cast"), "/messages");
  assert.equal(homeFor("network"), "/messages");
  assert.equal(homeFor("coordinator"), "/");
  assert.equal(memberKind("network"), null);
  assert.equal(memberKind("team"), "team");
});

test("menu: the coordinator sees People but never Settings", () => {
  const keys = (g: ReturnType<typeof navFor>) => g.flatMap((x) => x.items.map((i) => i.key));
  assert.ok(keys(navFor(false, [], "coordinator")).includes("people"));
  assert.ok(!keys(navFor(false, [], "coordinator")).includes("settings"));
  assert.ok(!keys(navFor(false, [])).includes("people"));
  assert.ok(keys(navFor(true, [])).includes("people"));
});

test("invitation email: names the production, the link and the phone note", () => {
  const e = invitationEmail({ firstName: "Ada", role: "cast", films: ["Test Film"], link: "https://x.test/join/abc", expires: "Friday", inviter: "Zee" });
  assert.match(e.subject, /Test Film/);
  assert.match(e.body, /https:\/\/x\.test\/join\/abc/);
  assert.match(e.body, /phone you want to use/);
  assert.match(invitationEmail({ firstName: "M", role: "coordinator", films: [], link: "l", expires: "f", inviter: "Z" }).body, /authenticator/);
});

test("inbox: only mail to department addresses is shared", () => {
  assert.equal(isSharedMail("Casting@bleuskm.com"), true);
  assert.equal(isSharedMail("a@b.test, crew@bleuskm.com"), true);
  assert.equal(isSharedMail("studio@bleuskm.com"), false);
  assert.equal(isSharedMail(""), false);
  assert.equal(isSharedMail("notcasting@bleuskm.com"), false);
  assert.equal(isSharedMail("casting@bleuskm.com.evil.test"), false);
});

test("emails: unfinished notes and empty fields stop a send", () => {
  assert.equal(unfinished("Dates: [Add the dates and times here.]"), "[Add the dates and times here.]");
  assert.equal(unfinished("See note [1] and [INT. HOUSE]"), null);
  assert.match(notReady("When: {{session_time}}", {})!, /session time/);
  assert.equal(notReady("Hi {{first_name}}{{#role}} as {{role}}{{/role}}", { first_name: "Ada" }), null);
});
