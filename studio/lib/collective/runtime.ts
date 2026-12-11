// BLEUSKM Collective: the worker's database connection.
//
// It signs in as collective_runtime, a login that holds no table privileges
// at all: it can only EXECUTE the agent_api functions, which check the lease
// token, the agent's tools and the budget on every call. It never uses the
// Supabase server key.

import "server-only";
import postgres from "postgres";
import type { Gate, GateReply, Job } from "./engine.ts";
import type { Usage } from "./pricing.ts";

let sql: ReturnType<typeof postgres> | null = null;

export function runtimeDb() {
  if (!sql) {
    sql = postgres(process.env.COLLECTIVE_DATABASE_URL!, {
      max: 2,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false, // works through the Supabase transaction pooler
      ssl: process.env.COLLECTIVE_DATABASE_SSL === "off" ? false : "require",
    });
  }
  return sql;
}

type Sql = ReturnType<typeof postgres>;
const one = async (q: Promise<{ r: unknown }[]>) => (await q)[0].r as GateReply;

export async function enqueueDue(db: Sql = runtimeDb()) {
  return (await db`select agent_api.enqueue_due() as r`)[0].r as { briefings_created: number; proposals_expired: number };
}

export async function claim(worker: string, max: number, db: Sql = runtimeDb()): Promise<Job[]> {
  return (await db`select agent_api.claim(${worker}, ${max}) as r`)[0].r as Job[];
}

/** The agent_api gate for one claimed run. */
export function gateFor(job: Job, db: Sql = runtimeDb()): Gate {
  const { run_id: run, token } = job;
  return {
    tool: (name, args) => one(db`select agent_api.tool(${run}, ${token}, ${name}, ${db.json(args as never)}) as r`),
    reserve: (model, est, searches) => one(db`select agent_api.budget_reserve(${run}, ${token}, ${model}, ${est}, ${searches}) as r`),
    settle: (res, model, u: Usage, cost, requestId) =>
      one(db`select agent_api.budget_settle(${run}, ${token}, ${res}, ${model}, ${u.input_tokens}, ${u.output_tokens},
                                            ${u.cache_read_input_tokens ?? 0}, ${u.cache_creation_input_tokens ?? 0},
                                            ${u.web_search_requests ?? 0}, ${cost}, ${requestId}) as r`),
    heartbeat: () => one(db`select agent_api.heartbeat(${run}, ${token}) as r`),
    finish: (outcome, cls, msg, retryIn) => one(db`select agent_api.finish(${run}, ${token}, ${outcome}, ${cls}, ${msg}, ${retryIn ?? 60}) as r`),
  };
}
