// BLEUSKM Collective: may the worker run here, now? Pure code (unit-tested).
//
// Four switches, all of which must be on: the deployment kill switch
// (COLLECTIVE_ENABLED=on), a deployment that may write (never a read-only
// Preview, which shares the live database), the three settings the worker
// needs, and the director's own switch in Agent HQ (checked in the database).

import { type Env, writeBlockReason } from "../hub/env.ts";

export const WORKER_VARS = ["ANTHROPIC_API_KEY", "COLLECTIVE_DATABASE_URL", "CRON_SECRET"] as const;

/** Why the worker can't run in this deployment, or null when it can. */
export function workerBlockReason(env: Env = process.env): string | null {
  if ((env.COLLECTIVE_ENABLED ?? "").trim() !== "on") return "The Collective is switched off for this deployment (COLLECTIVE_ENABLED is not \"on\").";
  const w = writeBlockReason(env);
  if (w) return w;
  const missing = WORKER_VARS.filter((k) => !(env[k] ?? "").trim());
  if (missing.length) return `The Collective isn't connected yet: ${missing.join(", ")} not set.`;
  const db = (env.COLLECTIVE_DATABASE_URL ?? "").trim();
  if (!/^postgres(ql)?:\/\/collective_runtime[.:@]/.test(db)) return "COLLECTIVE_DATABASE_URL must sign in as the collective_runtime login, never as the server or owner.";
  return null;
}

/** Names of missing settings, for the Agent HQ status card (never values). */
export function readiness(env: Env = process.env): { key: string; set: boolean }[] {
  return [...WORKER_VARS, "COLLECTIVE_ENABLED"].map((key) => ({ key, set: key === "COLLECTIVE_ENABLED" ? (env[key] ?? "").trim() === "on" : !!(env[key] ?? "").trim() }));
}

/** Constant-time check of the cron's bearer token. */
export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  const e = (secret ?? "").trim();
  const g = (header ?? "").replace(/^Bearer\s+/i, "").trim();
  if (e.length < 32 || !g) return false;
  let diff = g.length ^ e.length;
  for (let i = 0; i < e.length; i++) diff |= (g.charCodeAt(i % (g.length || 1)) ?? 0) ^ e.charCodeAt(i);
  return diff === 0;
}
