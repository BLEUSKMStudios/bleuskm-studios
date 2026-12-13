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
import Anthropic from "@anthropic-ai/sdk";
import postgres from "postgres";

const RUNTIME_URL = /^postgres(ql)?:\/\/collective_runtime[.:@]/;

export type DbCheck = { ok: boolean; message: string };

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
    const why = code === "28P01" ? "the password was refused" : code === "ENOTFOUND" || code === "ECONNREFUSED" ? "the pooler address couldn't be reached" : code === "CONNECT_TIMEOUT" ? "the connection timed out" : `error ${code ?? "unknown"}`;
    return { ok: false, message: `Database: couldn't sign in as collective_runtime (${why}). Check the password and COLLECTIVE_DATABASE_URL.` };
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
