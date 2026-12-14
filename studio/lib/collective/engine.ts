// BLEUSKM Collective: runs one claimed task. Pure orchestration (unit-tested):
// the database gate and the model call are passed in, so tests run it with
// fakes and the worker runs it with the real ones.
//
// The order never changes: read (through the gate) → reserve budget → call
// the model → settle the real cost → validate → save a PROPOSAL (through the
// gate) → finish. There is no tool here that sends, publishes, schedules or
// approves anything, and the model cannot add one: its replies are data.

import { backoffSeconds, classify, describe, type ErrorClass, ModelError } from "./errors.ts";
import { costOf, modelFor, type Models, type Tier, type Usage, worstCase } from "./pricing.ts";
import { buildPrompt, buildResearchPrompt, HOUSE_RULES, type PromptInput } from "./prompts.ts";
import { planEstimate, ROUTABLE, STEPS, type Step } from "./registry.ts";
import { type JsonSchema, replySchema, requestOf, ROUTE_SCHEMA, tidyBody, validate, withRequest } from "./schemas.ts";

export type Task = {
  id: string;
  title: string;
  brief: string;
  line: string | null;
  attempts: number;
  max_attempts: number;
  allow_opus: boolean;
  answer: string | null;
  question: string | null;
  handoff_note?: string | null;
  input_refs?: string[];
  trigger?: string;
};
export type Job = {
  run_id: string;
  token: string;
  task: Task;
  agent: { key: string; tools: string[] };
  playbook: { key: string; model_tier: Tier; opus_allowed: boolean; max_searches: number; needs_evidence: boolean };
  models: Models;
};

export type GateReply = { ok: boolean; error?: string; scope?: string; data?: unknown; output_id?: string; reservation_id?: string; status?: string; task_ids?: string[] };

/** The database, as the runtime login sees it: agent_api only. */
export type Gate = {
  tool(name: string, args: Record<string, unknown>): Promise<GateReply>;
  reserve(model: string, estimateUsd: number, searches: number): Promise<GateReply>;
  settle(reservation: string, model: string, usage: Usage, costUsd: number, requestId: string | null): Promise<GateReply>;
  heartbeat(): Promise<GateReply>;
  finish(outcome: "done" | "retry" | "failed" | "waiting" | "paused_budget", errorClass: ErrorClass | null, message: string | null, retryInSeconds?: number): Promise<GateReply>;
};

export type ModelRequest = {
  model: string;
  system: string;
  prompt: string;
  maxTokens: number;
  effort: "low" | "medium" | "high";
  schema?: JsonSchema;
  webSearch?: { maxUses: number };
};
export type ModelReply = {
  stopReason: string | null;
  text: string;
  usage: Usage;
  requestId: string | null;
  sources: { url: string; title: string }[];
};
export type CallModel = (req: ModelRequest) => Promise<ModelReply>;

export type Outcome = { outcome: string; costUsd: number; outputs: string[]; calls: number; error?: string };

class Stop extends Error {
  outcome: "retry" | "failed" | "waiting" | "paused_budget" | "done";
  cls: ErrorClass | null;
  constructor(outcome: Stop["outcome"], cls: ErrorClass | null, message: string) {
    super(message);
    this.outcome = outcome;
    this.cls = cls;
  }
}

const DAY = 86_400_000;

export async function runJob(job: Job, gate: Gate, call: CallModel, opts: { today: string; now?: () => number; random?: () => number } = { today: "" }): Promise<Outcome> {
  const now = opts.now ?? Date.now;
  const result: Outcome = { outcome: "done", costUsd: 0, outputs: [], calls: 0 };
  const step: Step | undefined = STEPS[job.playbook.key];

  // One model call: reserve the worst case first, then settle the real cost.
  const ask = async (req: ModelRequest, searches: number): Promise<ModelReply> => {
    const estimate = worstCase(req.model, req.system + req.prompt, req.maxTokens, searches);
    const r = await gate.reserve(req.model, estimate, searches);
    if (!r.ok) {
      if (r.error === "budget") throw new Stop("paused_budget", "budget", `Paused: the ${r.scope ?? "spending"} limit would be passed by this step (up to $${estimate.toFixed(4)}).`);
      throw new Stop("failed", r.error === "opus_not_allowed" || r.error === "not_permitted" ? "permission" : "config", `Refused before calling the model: ${r.error}`);
    }
    let reply: ModelReply;
    try {
      result.calls += 1;
      reply = await call(req);
    } catch (err) {
      await gate.settle(r.reservation_id!, req.model, { input_tokens: 0, output_tokens: 0 }, 0, null);
      throw err;
    }
    const cost = costOf(req.model, reply.usage);
    result.costUsd += cost;
    await gate.settle(r.reservation_id!, req.model, reply.usage, cost, reply.requestId);
    if (reply.stopReason === "refusal") throw new Stop("failed", "refusal", describe("refusal"));
    return reply;
  };

  const read = async (tool: string, args: Record<string, unknown> = {}) => {
    const r = await gate.tool(tool, args);
    if (!r.ok) throw new Stop("failed", "permission", `Read refused: ${tool} (${r.error})`);
    return r.data;
  };

  const save = async (tool: string, args: Record<string, unknown>) => {
    const r = await gate.tool(tool, args);
    if (!r.ok) {
      if (r.error === "kind_not_permitted" || r.error === "not_permitted" || r.error === "not_leased") throw new Stop("failed", "permission", `Save refused: ${r.error}`);
      throw new Stop("retry", "invalid_output", `Save refused: ${r.error}`);
    }
    return r;
  };

  try {
    if (!step) throw new Stop("failed", "config", `No steps defined for playbook ${job.playbook.key}`);
    const model = modelFor(job.models, job.playbook.model_tier, job.task.allow_opus && job.playbook.opus_allowed);

    // 1. Reads, all through the gate.
    const reads: Record<string, unknown> = {};
    for (const tool of step.reads) reads[tool] = await read(tool);

    const input: PromptInput = {
      playbook: job.playbook.key,
      task: { title: job.task.title, brief: job.task.brief, line: job.task.line, answer: job.task.answer, handoff_note: job.task.handoff_note ?? null },
      today: opts.today,
      reads,
      research: null,
    };

    // 2. Research (two steps: search first, then write citing only what was found).
    // A step without research may cite only the sources of the proposals it was
    // handed that the director has ACCEPTED (an ARCHIVE study's ledger carried
    // into its Instagram posts). Nothing else counts as a source.
    let sources: { url: string; title: string }[] = [];
    if (!step.research) sources = inheritedSources(reads.output_read);
    if (step.research) {
      const searches = job.playbook.max_searches;
      if (searches < 1 || !job.agent.tools.includes("web_search")) throw new Stop("failed", "permission", "This playbook needs web research, which the agent isn't allowed.");
      const r = await ask({ model, system: HOUSE_RULES, prompt: buildResearchPrompt(input), maxTokens: 3000, effort: "medium", webSearch: { maxUses: searches } }, searches);
      const seen = new Set<string>();
      sources = r.sources.filter((s) => /^https:\/\/\S+$/.test(s.url) && !seen.has(s.url) && (seen.add(s.url), true)).slice(0, 40);
      if (sources.length === 0) throw new Stop("failed", "invalid_output", "The research step found no usable https sources, so nothing was written.");
      input.research = { notes: r.text.slice(0, 12000), sources };
      await gate.heartbeat();
    }

    // 3. Write, as structured output; one repair attempt if it doesn't fit.
    const schema = step.kind === null ? ROUTE_SCHEMA : replySchema(step.kind);
    const evidenceUrls = sources.map((s) => s.url);
    let prompt = buildPrompt(input);
    let parsed: Record<string, unknown> | null = null;
    let problems: string[] = [];
    for (let attempt = 0; attempt < 2 && parsed === null; attempt++) {
      const r = await ask({ model, system: HOUSE_RULES, prompt, maxTokens: step.maxTokens, effort: step.effort, schema }, 0);
      let value: unknown;
      try {
        value = JSON.parse(r.text);
      } catch {
        value = undefined;
      }
      // A cut-off answer would be cut off again at the same limit: stop here,
      // with no repair call and no paid retry from the queue. The director can
      // retry from the task page once the limit is right.
      if (r.stopReason === "max_tokens") {
        throw new Stop("failed", "invalid_output", `The answer was cut off at the ${step.maxTokens}-token limit, so nothing was saved. It was not retried automatically; use Try again on this task once the limit is raised.`);
      }
      problems = value === undefined ? ["the answer wasn't valid JSON"] : validate(schema, value);
      if (problems.length === 0) {
        const v = value as Record<string, unknown>;
        if (step.kind && step.kind !== "idea" && v.body) {
          const t = tidyBody(step.kind, v.body as Record<string, unknown>, evidenceUrls, requestOf(job.task.brief));
          problems = t.problems;
          v.body = t.body;
        }
        if (step.kind === "idea") {
          for (const idea of (v.ideas as { body: Record<string, unknown> }[]) ?? []) idea.body = tidyBody("idea", idea.body, evidenceUrls).body;
        }
        if (problems.length === 0) parsed = v;
      }
      if (parsed === null) prompt = `${buildPrompt(input)}\n\nYour previous answer had these problems; fix them:\n- ${problems.slice(0, 10).join("\n- ")}`;
      await gate.heartbeat();
    }
    if (parsed === null) throw new Stop("retry", "invalid_output", `${describe("invalid_output")} ${problems.slice(0, 3).join("; ")}`.slice(0, 480));

    // 4. A question for the director pauses the task (once per task).
    const question = typeof parsed.question === "string" ? parsed.question.trim() : "";
    if (question && !job.task.answer) {
      await save("ask_director", { question });
      throw new Stop("waiting", null, "Waiting for the director's answer.");
    }

    // 5. Save the proposal(s), through the gate.
    const expires = step.expiresInDays ? new Date(now() + step.expiresInDays * DAY).toISOString() : undefined;
    if (step.kind === null) {
      const tasks = (parsed.tasks as { agent: string; playbook: string; title: string; brief: string; line: string; after: number }[]).filter((t) =>
        ROUTABLE.some((r) => r.agent === t.agent && r.playbook === t.playbook),
      );
      if (tasks.length === 0) throw new Stop("failed", "invalid_output", "The request couldn't be matched to a playbook.");
      const estimate = planEstimate(
        tasks.map((t) => t.playbook),
        (s) => worstCase(job.models.routine, HOUSE_RULES + "x".repeat(20000), s.maxTokens, 0),
      );
      const r = await save("plan_tasks", {
        tasks: tasks.map((t, i) => ({ agent: t.agent, playbook: t.playbook, title: t.title, brief: withRequest(t.brief, requestOf(job.task.brief)), line: t.line, ...(t.after >= 0 && t.after < i ? { after: t.after } : {}) })),
        estimate_usd: Math.round(estimate * 10000) / 10000,
      });
      result.outputs.push(...(r.task_ids ?? []));
    } else if (step.kind === "briefing") {
      const body = parsed.body as Record<string, unknown>;
      const r = await save("write_briefing", { title: String(parsed.title || `Briefing ${opts.today}`), summary: String(body.headline ?? ""), body, step_key: "main", expires_at: expires });
      result.outputs.push(r.output_id!);
    } else if (step.kind === "idea") {
      const ideas = parsed.ideas as { summary: string; body: Record<string, unknown> }[];
      for (const [i, idea] of ideas.entries()) {
        const r = await save("save_output", { kind: "idea", step_key: `idea-${i + 1}`, title: String(idea.body.title), summary: idea.summary, body: idea.body, line: job.task.line, expires_at: expires });
        result.outputs.push(r.output_id!);
      }
    } else {
      const body = parsed.body as Record<string, unknown>;
      const cited = new Set(((body.ledger as { source_url?: string }[]) ?? []).map((l) => l.source_url).filter(Boolean));
      const evidence = sources.filter((s) => cited.has(s.url) || (step.research && cited.size === 0)).map((s) => ({ url: s.url, title: s.title, source_kind: "web" }));
      const r = await save("save_output", {
        kind: step.kind,
        step_key: "main",
        title: String(parsed.title),
        summary: String(parsed.summary ?? ""),
        body,
        line: job.task.line,
        evidence,
        expires_at: expires,
      });
      result.outputs.push(r.output_id!);
      // A plan from the Chief of Staff already holds its own follow-on task, so only direct work hands off.
      if (step.handoff && job.task.trigger !== "plan" && job.agent.tools.includes("request_handoff")) {
        await gate.tool("request_handoff", {
          agent: step.handoff.agent,
          playbook: step.handoff.playbook,
          title: `${step.handoff.title}: ${String(parsed.title).slice(0, 150)}`,
          brief: job.task.brief,
          output_ids: [r.output_id],
          note: "Starts once the director accepts the study.",
          after_acceptance: true,
        });
      }
    }

    await gate.finish("done", null, null);
    return result;
  } catch (err) {
    let stop: Stop;
    if (err instanceof Stop) stop = err;
    else {
      const cls = classify(err);
      stop = new Stop(cls === "transient" ? "retry" : "failed", cls, describe(cls, err));
    }
    const retryIn = stop.outcome === "retry" ? backoffSeconds(job.task.attempts, opts.random) : undefined;
    await gate.finish(stop.outcome, stop.cls, stop.message, retryIn);
    result.outcome = stop.outcome === "retry" && job.task.attempts >= job.task.max_attempts ? "failed" : stop.outcome;
    result.error = stop.message;
    return result;
  }
}

/** https sources of the handed proposals the director accepted (from the output_read gate tool). */
export function inheritedSources(outputRead: unknown): { url: string; title: string }[] {
  const outs = (outputRead as { outputs?: { status?: string; evidence?: { url?: string; title?: string }[] }[] } | null)?.outputs ?? [];
  const seen = new Set<string>();
  const list: { url: string; title: string }[] = [];
  for (const o of Array.isArray(outs) ? outs : []) {
    if (o.status !== "accepted" && o.status !== "edited_accepted") continue;
    for (const e of o.evidence ?? []) {
      if (typeof e.url === "string" && /^https:\/\/\S+$/.test(e.url) && !seen.has(e.url)) {
        seen.add(e.url);
        list.push({ url: e.url, title: String(e.title ?? "") });
      }
    }
  }
  return list.slice(0, 60);
}

export { ModelError };
