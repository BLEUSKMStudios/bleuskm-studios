// The read-only integration API (Rocky's dashboard). Pure code (unit-tested).
//
// The database decides who may read what (integration_api.call). This file
// reads the request, writes the page cursor, and lists the fields a reply may
// carry, as a second check on top of the database's own list.

import { createHash, createHmac } from "node:crypto";
import { type Env, isPreview } from "../hub/env.ts";
import { hashToken, isToken, newToken } from "../hub/links.ts";

export const API_PATH = "/api/integrations/v1";
export const SCHEMA_VERSION = "1.0";
export const TOKEN_PREFIX = "bsk_rdr_";
export const SCOPES = ["summary:read", "tasks:read", "submissions:read", "inquiries:read", "projects:read"] as const;
const LISTS = ["tasks", "submissions", "inquiries", "projects"] as const;
export const ENDPOINTS = ["health", "summary", ...LISTS] as const;
export type Endpoint = (typeof ENDPOINTS)[number];
export const isList = (e: string): e is (typeof LISTS)[number] => (LISTS as readonly string[]).includes(e);

/**
 * Why the API is off here, or null when it may answer. Off unless switched on,
 * and always off on Previews, which share the live database.
 */
export function apiBlockReason(env: Env = process.env): string | null {
  if (isPreview(env)) return "The integration API never runs on a Preview.";
  if ((env.STUDIO_INTEGRATION_API ?? "").trim() !== "on") return "The integration API is switched off (STUDIO_INTEGRATION_API is not \"on\").";
  const db = (env.INTEGRATION_DATABASE_URL ?? "").trim();
  if (!db) return "INTEGRATION_DATABASE_URL is not set.";
  if (!/^postgres(ql)?:\/\/rocky_dashboard_readonly[.:@]/.test(db)) return "INTEGRATION_DATABASE_URL must sign in as rocky_dashboard_readonly, never as the server or owner.";
  return null;
}

/** A new access token and the hash that is stored. The token is shown once. */
export function makeToken(): { token: string; hash: string } {
  const token = TOKEN_PREFIX + newToken();
  return { token, hash: hashToken(token) };
}

/** The hash of a well-formed bearer token, or null. */
export function bearerHash(header: string | null): string | null {
  const m = /^Bearer ([\x21-\x7e]{1,200})$/i.exec(header ?? "");
  if (!m || !m[1].startsWith(TOKEN_PREFIX) || !isToken(m[1].slice(TOKEN_PREFIX.length))) return null;
  return hashToken(m[1]);
}

/** A scrambled network address: enough to slow down guessing, useless to anyone else. */
export function addressHash(forwarded: string | null, secret: string): string {
  const ip = (forwarded ?? "").split(",")[0].trim() || "unknown";
  return createHmac("sha256", secret).update(ip).digest("hex").slice(0, 32);
}

export type ListParams = {
  limit: number; view: "full" | "ids"; updated_since?: string; project_id?: string;
  as_of?: string; after_changed?: string; after_id?: string;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const isTime = (v: unknown): v is string => typeof v === "string" && TIME.test(v) && !Number.isNaN(Date.parse(v));

const filterKey = (endpoint: string, p: ListParams) =>
  createHash("sha256").update(JSON.stringify([endpoint, p.view, p.updated_since ?? null, p.project_id?.toLowerCase() ?? null])).digest("hex").slice(0, 16);

/** Marks a place in one list. It grants nothing: every page checks the token again. */
export function encodeCursor(endpoint: string, p: ListParams, at: { as_of: string; changed: string; id: string }): string {
  return Buffer.from(JSON.stringify({ f: filterKey(endpoint, p), a: at.as_of, t: at.changed, i: at.id })).toString("base64url");
}

/** Reads the address. Null means a bad request: unknown, repeated or malformed filters, or someone else's cursor. */
export function readParams(endpoint: Endpoint, q: URLSearchParams): ListParams | null {
  const allowed = !isList(endpoint) ? [] : ["updated_since", "cursor", "limit", "view", ...(endpoint === "tasks" || endpoint === "submissions" ? ["project_id"] : [])];
  const keys = [...q.keys()];
  if (keys.some((k) => !allowed.includes(k)) || new Set(keys).size !== keys.length) return null;
  const limit = q.get("limit") ?? "50";
  const view = q.get("view") ?? "full";
  const since = q.get("updated_since");
  const project = q.get("project_id");
  if (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100) return null;
  if (view !== "full" && view !== "ids") return null;
  if (since !== null && (!isTime(since) || view === "ids")) return null;
  if (project !== null && !UUID.test(project)) return null;
  const p: ListParams = { limit: Number(limit), view, ...(since ? { updated_since: since } : {}), ...(project ? { project_id: project } : {}) };
  const cursor = q.get("cursor");
  if (cursor === null) return p;
  if (cursor.length > 512) return null;
  try {
    const c = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Record<string, unknown>;
    if (c.f !== filterKey(endpoint, p) || !isTime(c.a) || !isTime(c.t) || typeof c.i !== "string" || !UUID.test(c.i)) return null;
    return { ...p, as_of: c.a, after_changed: c.t, after_id: c.i };
  } catch {
    return null;
  }
}

type Row = Record<string, unknown>;
const FIELDS: Record<(typeof LISTS)[number], readonly string[]> = {
  tasks: ["title", "status", "stage", "due_on", "completed_on", "project"],
  submissions: ["kind", "status", "role", "project", "received_at"],
  inquiries: ["kind", "type", "status", "received_at"],
  projects: ["title", "type", "status", "current_stage", "start_date", "end_date", "stages"],
};

/** Only the approved fields, with a full Studio OS link. Anything else is dropped. */
export function shapeRow(endpoint: (typeof LISTS)[number], view: "full" | "ids", row: Row, base: string): Row {
  const head = { id: row.id, updated_at: row.updated_at };
  if (view === "ids") return head;
  const out: Row = { id: row.id };
  for (const k of FIELDS[endpoint]) {
    const v = row[k] ?? null;
    out[k] = k === "project" && v ? { id: (v as Row).id, title: (v as Row).title } : v;
  }
  return { ...out, updated_at: row.updated_at, url: base + String(row.path) };
}

export const ERRORS = {
  bad_request: [400, "One of the filters isn't valid."],
  unauthorized: [401, "A valid access token is required."],
  insufficient_scope: [403, "This token can't read this endpoint."],
  not_found: [404, "Not found."],
  method_not_allowed: [405, "This API is read-only. Use GET."],
  rate_limited: [429, "Too many requests. Wait before trying again."],
  unavailable: [503, "Studio OS can't answer right now. Try again shortly."],
} as const;
export type ErrorCode = keyof typeof ERRORS;

export type Reply = { ok: true; as_of: string; data?: unknown; total?: number; has_more?: boolean; client?: string; scopes?: string[]; expires_at?: string } | { ok: false; code: ErrorCode; retry_after?: number };

/** The body of a successful reply. */
export function successBody(endpoint: Endpoint, p: ListParams, r: Extract<Reply, { ok: true }>, requestId: string, base: string): Row {
  const head = { schema_version: SCHEMA_VERSION, request_id: requestId };
  if (endpoint === "health") {
    return { ...head, status: "ok", api_version: "v1", server_time: r.as_of, credential: { client: r.client, scopes: r.scopes, expires_at: r.expires_at } };
  }
  if (!isList(endpoint)) {
    const s = r.data as Row;
    return { ...head, as_of: r.as_of, projects: s.projects, tasks: s.tasks, submissions: s.submissions, inquiries: s.inquiries, by_project: s.by_project, links: { dashboard: `${base}/` } };
  }
  const rows = r.data as Row[];
  const last = rows.at(-1);
  return {
    ...head, as_of: r.as_of, total: r.total, has_more: r.has_more,
    next_cursor: r.has_more && last ? encodeCursor(endpoint, p, { as_of: r.as_of, changed: String(last.updated_at), id: String(last.id) }) : null,
    // Two minutes of overlap, so a change saved while this page was read is never missed.
    next_updated_since: r.has_more || p.view === "ids" ? null : new Date(Date.parse(r.as_of) - 120_000).toISOString(),
    data: rows.map((x) => shapeRow(endpoint, p.view, x, base)),
  };
}
