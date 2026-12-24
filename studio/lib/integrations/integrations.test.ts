import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { addressHash, apiBlockReason, bearerHash, encodeCursor, makeToken, readParams, type Reply, shapeRow, successBody } from "./rules.ts";
import { nextAfterSignIn } from "../auth/decide.ts";
import { hashToken } from "../hub/links.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const AT = "2026-12-24T18:00:00.123456+00:00";
const BASE = "https://studio.bleuskm.com";
const q = (s: string) => new URLSearchParams(s);
const db = "postgresql://rocky_dashboard_readonly.ref:x@host:6543/postgres";

test("off unless switched on, never on a Preview, and only with its own login", () => {
  assert.equal(apiBlockReason({ STUDIO_INTEGRATION_API: "on", INTEGRATION_DATABASE_URL: db }), null);
  assert.ok(apiBlockReason({ INTEGRATION_DATABASE_URL: db }));
  assert.ok(apiBlockReason({ STUDIO_INTEGRATION_API: "on" }));
  assert.ok(apiBlockReason({ STUDIO_INTEGRATION_API: "on", INTEGRATION_DATABASE_URL: db, VERCEL_ENV: "preview" }));
  assert.ok(apiBlockReason({ STUDIO_INTEGRATION_API: "on", INTEGRATION_DATABASE_URL: db, VERCEL_ENV: "preview", STUDIO_PREVIEW_WRITES: "allow" }));
  for (const who of ["postgres.ref", "collective_runtime.ref", "rocky_dashboard_readonly_x"]) {
    assert.ok(apiBlockReason({ STUDIO_INTEGRATION_API: "on", INTEGRATION_DATABASE_URL: `postgresql://${who}:x@host/postgres` }), who);
  }
});

test("tokens: 256 bits, only the hash is kept, and only a well-formed bearer header counts", () => {
  const { token, hash } = makeToken();
  assert.match(token, /^bsk_rdr_[A-Za-z0-9_-]{43}$/);
  assert.equal(hash, hashToken(token));
  assert.equal(bearerHash(`Bearer ${token}`), hash);
  for (const bad of [null, "", token, `Basic ${token}`, `Bearer ${token}x`, `Bearer ${token} x`, `Bearer ${token.slice(8)}`, "Bearer bsk_rdr_"]) assert.equal(bearerHash(bad), null);
});

test("addresses are scrambled", () => {
  const h = addressHash("203.0.113.9, 10.0.0.1", "k");
  assert.match(h, /^[0-9a-f]{32}$/);
  assert.equal(h, addressHash("203.0.113.9", "k"));
  assert.notEqual(h, addressHash("203.0.113.9", "other"));
});

test("filters: only known, single, well-formed ones", () => {
  assert.deepEqual(readParams("tasks", q("")), { limit: 50, view: "full" });
  assert.ok(readParams("tasks", q(`limit=100&project_id=${ID}&updated_since=2026-12-24T12:00:00Z`)));
  for (const bad of ["limit=0", "limit=101", "limit=1e2", "limit=5&limit=6", "view=all", "updated_since=yesterday", "updated_since=2026-12-24", "token=x",
    "project_id=1", "cursor=%%%", "cursor=e30", "view=ids&updated_since=2026-12-24T12:00:00Z", "select=email"]) assert.equal(readParams("tasks", q(bad)), null, bad);
  assert.equal(readParams("inquiries", q(`project_id=${ID}`)), null);
  assert.equal(readParams("summary", q("limit=5")), null);
});

test("cursor: continues the same list only", () => {
  const p = readParams("tasks", q("limit=2"))!;
  const c = encodeCursor("tasks", p, { as_of: AT, changed: AT, id: ID });
  assert.deepEqual(readParams("tasks", q(`limit=2&cursor=${c}`)), { ...p, as_of: AT, after_changed: AT, after_id: ID });
  assert.equal(readParams("submissions", q(`cursor=${c}`)), null, "another list");
  assert.equal(readParams("tasks", q(`cursor=${c}&project_id=${ID}`)), null, "other filters");
  assert.equal(readParams("tasks", q(`cursor=${c}&view=ids`)), null, "another view");
  assert.equal(readParams("tasks", q(`cursor=${c.slice(0, -6)}`)), null, "edited");
});

test("replies carry approved fields only, whatever the database returns", () => {
  const leaky = { id: ID, updated_at: AT, path: "/x", title: "T", kind: "cast", status: "submitted", email: "LEAK", full_name: "LEAK", payload: { a: "LEAK" }, project: { id: ID, title: "P", drive_folder_id: "LEAK" } };
  for (const e of ["tasks", "submissions", "inquiries", "projects"] as const) {
    assert.ok(!JSON.stringify(shapeRow(e, "full", leaky, BASE)).includes("LEAK"), e);
    assert.deepEqual(Object.keys(shapeRow(e, "ids", leaky, BASE)), ["id", "updated_at"]);
  }
  assert.equal(shapeRow("tasks", "full", leaky, BASE).url, `${BASE}/x`);
});

test("pages: a cursor while there is more, then the next poll time with two minutes of overlap", () => {
  const p = readParams("tasks", q("limit=1"))!;
  const r = (has_more: boolean): Extract<Reply, { ok: true }> => ({ ok: true, as_of: AT, total: 2, has_more, data: [{ id: ID, updated_at: AT, path: "/tracking/x" }] });
  const more = successBody("tasks", p, r(true), "r", BASE);
  assert.ok(more.next_cursor); assert.equal(more.next_updated_since, null);
  const last = successBody("tasks", p, r(false), "r", BASE);
  assert.equal(last.next_cursor, null); assert.equal(last.next_updated_since, "2026-12-24T17:58:00.123Z");
});

test("the API code never touches the server key or the session", () => {
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  const code = ["./db.ts", "./rules.ts", "../../app/api/integrations/v1/[[...path]]/route.ts"].map(read).join("\n");
  assert.ok(!/createAdminClient|SUPABASE_SECRET_KEY|lib\/supabase|loadSession/.test(code));
  assert.deepEqual(readdirSync(new URL("../../app/api/integrations", import.meta.url)), ["v1"]);
});

test("after sign-in: back to a hub page, never another site or a sign-in step", () => {
  assert.equal(nextAfterSignIn("/productions/lmlt/casting/applicants/1?tab=x"), "/productions/lmlt/casting/applicants/1?tab=x");
  assert.equal(nextAfterSignIn("/set-password"), "/set-password", "the invitation flow keeps working");
  for (const bad of [null, "", "x", "//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "/x\\y", "https://evil.test", "/api/x", "/auth/signout", "/login?next=/x", "/mfa"]) assert.equal(nextAfterSignIn(bad), "/", String(bad));
});
