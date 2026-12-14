// BLEUSKM Collective: pre-activation connection checks for the director.
//
// They work while the Collective is switched off, and they can't start a
// task or spend anything:
// - the database check signs in as collective_runtime through
//   COLLECTIVE_DATABASE_URL and runs one read-only query about its own
//   privileges (no agent function is called, nothing is written);
// - the key check lists one model from the Anthropic Models API, which uses
//   no tokens and is not billed. No message is ever sent to a model here.
// Results name counts and outcomes only, never a secret.

import "server-only";
import { lookup } from "node:dns/promises";
import Anthropic from "@anthropic-ai/sdk";
import postgres from "postgres";

const RUNTIME_URL = /^postgres(ql)?:\/\/collective_runtime[.:@]/;

export type DbCheck = { ok: boolean; message: string };

export type Target = { host: string; port: string; user: string; database: string; problems: string[]; summary: string };

/**
 * What a COLLECTIVE_DATABASE_URL points at, without the password (unit-tested).
 * Hostnames, ports and the login name are not secret; the password is never
 * returned, only whether it would break the URL.
 */
export function describeTarget(raw: string, parsedHost?: string, parsedPort?: number | string): Target {
  const url = raw.trim();
  const problems: string[] = [];
  if (/^["']|["']$/.test(url)) problems.push("the value is wrapped in quotes; paste it without quotes");
  const rest = url.replace(/^postgres(ql)?:\/\//, "");
  const at = rest.lastIndexOf("@");
  const userinfo = at >= 0 ? rest.slice(0, at) : "";
  const after = at >= 0 ? rest.slice(at + 1) : rest;
  const colon = userinfo.indexOf(":");
  const user = colon >= 0 ? userinfo.slice(0, colon) : userinfo;
  const password = colon >= 0 ? userinfo.slice(colon + 1) : "";
  const m = after.match(/^([^:/?#]*)(?::(\d+))?(?:\/([^?#]*))?/) ?? [];
  const host = m[1] ?? "";
  const port = m[2] ?? "5432 (default)";
  const database = m[3] ?? "";
  if (!password) problems.push("no password in the URL");
  else if (/[/?#@:[\]\s"'\\]|%(?![0-9A-Fa-f]{2})/.test(password)) problems.push("the password contains a character that must be URL-encoded (one of / ? # @ : [ ] % space quote backslash), so the driver misreads the address; use a letters-and-numbers password, or encode it");
  if (password.startsWith("[") && password.endsWith("]")) problems.push("the password is still in [brackets] from the template");
  if (/^db\.[a-z0-9]+\.supabase\.co$/.test(host)) problems.push("this is the direct database host, which is IPv6-only and can't be reached from Vercel; use the shared pooler host");
  else if (!/\.pooler\.supabase\.com$/.test(host)) problems.push(`the host "${host}" is not a Supabase pooler host (expected aws-…-<region>.pooler.supabase.com)`);
  if (m[2] && m[2] !== "6543") problems.push(`port ${m[2]} is not the transaction pooler (6543)`);
  if (!/^collective_runtime\.[a-z0-9]{20}$/.test(user)) problems.push("the login should be collective_runtime.<project ref> for the shared pooler");
  if (database && database !== "postgres") problems.push(`the database is "${database}", expected postgres`);
  if (parsedHost !== undefined && parsedHost !== host) problems.push(`the driver reads a different host than "${host}" (something in the password breaks the URL)`);
  if (parsedPort !== undefined && m[2] && String(parsedPort) !== m[2]) problems.push(`the driver reads the port as ${parsedPort}`);
  const summary = `Host ${host || "(none)"}, port ${port}, login ${user || "(none)"}, database ${database || "(none)"}, password ${password ? "present (not shown)" : "missing"}.`;
  return { host, port, user, database, problems, summary };
}

/** Pure wording for the database check (unit-tested). */
export function describeDb(r: { user: string; functions: number; tables: number; outside: number }): DbCheck {
  if (r.user !== "collective_runtime") return { ok: false, message: `Connected, but as ${r.user}, not collective_runtime. Fix COLLECTIVE_DATABASE_URL.` };
  if (r.tables > 0 || r.outside > 0) return { ok: false, message: `Connected as collective_runtime, but it holds ${r.tables} table privilege(s) and ${r.outside} function grant(s) outside agent_api. Don't activate; tell Claude.` };
  if (r.functions === 0) return { ok: false, message: "Connected as collective_runtime, but it can't run any agent function. Don't activate; tell Claude." };
  return { ok: true, message: `Database: connected through the pooler as collective_runtime. It can run ${r.functions} agent functions and holds 0 table privileges. Nothing was written.` };
}

export async function checkRuntimeDb(env: NodeJS.ProcessEnv = process.env): Promise<DbCheck> {
  const url = (env.COLLECTIVE_DATABASE_URL ?? "").trim();
  if (!url) return { ok: false, message: "Database: COLLECTIVE_DATABASE_URL is not set in this deployment." };
  if (!RUNTIME_URL.test(url)) return { ok: false, message: "Database: COLLECTIVE_DATABASE_URL must sign in as collective_runtime." };
  const sql = postgres(url, { max: 1, idle_timeout: 1, connect_timeout: 10, prepare: false, ssl: env.COLLECTIVE_DATABASE_SSL === "off" ? false : "require" });
  const t = describeTarget(url, String(sql.options.host?.[0] ?? ""), sql.options.port?.[0]);
  try {
    const [r] = await sql`
      select current_user::text as user,
        (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'agent_api' and has_function_privilege(p.oid, 'execute')) as functions,
        (select count(*)::int from information_schema.role_table_grants where grantee = current_user) as tables,
        (select count(*)::int from information_schema.role_routine_grants
          where grantee = current_user and routine_schema <> 'agent_api') as outside`;
    return describeDb(r as { user: string; functions: number; tables: number; outside: number });
  } catch (e) {
    const code = (e as { code?: string }).code;
    const why = code === "28P01" ? "the password was refused" : code === "ENOTFOUND" ? "the host name doesn't resolve" : code === "ECONNREFUSED" ? "the host refused the connection" : code === "CONNECT_TIMEOUT" ? "the connection timed out" : `error ${code ?? "unknown"}`;
    let dns = "";
    if (t.host && (code === "ENOTFOUND" || code === "ECONNREFUSED" || code === "CONNECT_TIMEOUT")) {
      dns = await lookup(t.host, { all: true })
        .then((a) => ` DNS: ${t.host} resolves (${a.some((x) => x.family === 4) ? "IPv4" : "IPv6 only"}).`)
        .catch((d: { code?: string }) => ` DNS: ${t.host} does not resolve (${d.code ?? "error"}).`);
    }
    const fix = t.problems.length ? ` Likely cause: ${t.problems.join("; ")}.` : "";
    return { ok: false, message: `Database: couldn't sign in as collective_runtime (${why}; code ${code ?? "unknown"}). The URL reads as: ${t.summary}${dns}${fix}` };
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }
}

export async function checkApiKey(env: NodeJS.ProcessEnv = process.env): Promise<DbCheck> {
  if (!(env.ANTHROPIC_API_KEY ?? "").trim()) return { ok: false, message: "API key: ANTHROPIC_API_KEY is not set in this deployment." };
  try {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 15_000 });
    const page = await client.models.list({ limit: 1 });
    return { ok: true, message: `API key: accepted by Anthropic (${page.data.length ? "models are listed" : "no models listed"}). This check sends no message to a model, uses no tokens and costs nothing.` };
  } catch (e) {
    const status = (e as { status?: number }).status;
    const why = status === 401 ? "the key was refused" : status === 403 ? "the key isn't allowed to do this" : status === 429 ? "rate limited, try again in a minute" : `error ${status ?? "network"}`;
    return { ok: false, message: `API key: check failed (${why}). Nothing was spent.` };
  }
}
