// BLEUSKM Collective: one worker pass. Called by the daily cron and right
// after the director asks for something. It does housekeeping (expired
// proposals, the daily briefing), claims what it may, and runs each task.

import "server-only";
import { callClaude } from "./claude.ts";
import { runJob, type Outcome } from "./engine.ts";
import { workerBlockReason } from "./guard.ts";
import { claim, enqueueDue, gateFor } from "./runtime.ts";

const todayCentral = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());

export type TickResult = { ok: boolean; blocked?: string; ran: { task: string; playbook: string; outcome: string; costUsd: number }[]; housekeeping?: unknown };

/** Run up to `rounds` claim rounds (each claims at most `perRound` tasks), stopping before `budgetMs`. */
export async function runTick(opts: { worker?: string; rounds?: number; perRound?: number; budgetMs?: number } = {}): Promise<TickResult> {
  const blocked = workerBlockReason();
  if (blocked) return { ok: false, blocked, ran: [] };
  const started = Date.now();
  const worker = (opts.worker ?? `vercel-${process.env.VERCEL_REGION ?? "local"}`).slice(0, 100);
  const housekeeping = await enqueueDue();
  const ran: TickResult["ran"] = [];
  for (let round = 0; round < (opts.rounds ?? 3); round++) {
    if (Date.now() - started > (opts.budgetMs ?? 200_000)) break;
    const jobs = await claim(worker, opts.perRound ?? 2);
    if (jobs.length === 0) break;
    const results = await Promise.all(
      jobs.map(async (job) => {
        const r: Outcome = await runJob(job, gateFor(job), callClaude, { today: todayCentral() });
        return { task: job.task.id, playbook: job.playbook.key, outcome: r.outcome, costUsd: r.costUsd };
      }),
    );
    ran.push(...results);
  }
  return { ok: true, ran, housekeeping };
}
