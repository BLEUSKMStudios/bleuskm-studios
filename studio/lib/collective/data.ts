import "server-only";

import { loadSession } from "@/lib/auth/session";

// Reads for Agent HQ, as the signed-in director. Row Level Security returns
// rows only to the owner, so anyone else sees empty lists (and the pages
// themselves are owner-only).

export type AgSettings = {
  enabled: boolean; max_concurrent: number; plan_threshold_usd: number; run_ceiling_usd: number; run_ceiling_opus_usd: number;
  briefing_enabled: boolean; briefing_hour: number; max_attempts: number; requests_per_minute: number; updated_at: string;
};
export type Agent = {
  key: string; name: string; role: string; responsibilities: string; kind: string; phase: string; model_tier: string;
  tools: string[]; output_kinds: string[]; monthly_cap_usd: number; daily_task_cap: number; enabled: boolean; sort: number;
};
export type Playbook = {
  key: string; agent_key: string; name: string; description: string; line: string; output_kind: string | null; model_tier: string;
  opus_allowed: boolean; needs_evidence: boolean; max_searches: number; routable: boolean; enabled: boolean; sort: number;
};
export type Task = {
  id: string; title: string; brief: string; agent_key: string; playbook_key: string; production_id: string | null; line: string | null;
  priority: number; status: string; trigger: string; parent_id: string | null; handoff_from: string | null; depth: number;
  wait_for_task: string | null; input_refs: string[]; handoff_note: string | null; allow_opus: boolean; question: string | null; answer: string | null;
  estimate_usd: number | null; attempts: number; max_attempts: number; next_attempt_at: string; last_error: string | null;
  created_at: string; updated_at: string; finished_at: string | null;
};
export type Output = {
  id: string; task_id: string; agent_key: string; step_key: string; kind: string; line: string | null; title: string; summary: string | null;
  body: Record<string, unknown>; edited_body: Record<string, unknown> | null; status: string; reject_reason: string | null;
  duplicate_of: string | null; decided_at: string | null; promoted_table: string | null; promoted_id: string | null;
  expires_at: string | null; created_at: string;
};
export type Evidence = { id: number; output_id: string; url: string | null; title: string | null; publisher: string | null; excerpt: string | null; source_kind: string; fresh_until: string | null };
export type Run = { id: string; task_id: string; agent_key: string; attempt: number; worker: string | null; started_at: string; finished_at: string | null; outcome: string | null; error_class: string | null; error_message: string | null; cost_usd: number; security_flag: boolean };
export type Step = { id: number; run_id: string; tool: string; ok: boolean; summary: string | null; at: string };
export type Reference = { id: string; title: string; origin: string; kind: string; body: string; source_url: string | null; received_on: string | null; active: boolean; created_at: string; updated_at: string };

const num = <T extends Record<string, unknown>>(r: T, keys: string[]) => {
  for (const k of keys) if (r[k] !== null && r[k] !== undefined) (r as Record<string, unknown>)[k] = Number(r[k]);
  return r;
};

export async function settings(): Promise<AgSettings | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("ag_settings").select("*").maybeSingle();
  return data ? (num(data, ["plan_threshold_usd", "run_ceiling_usd", "run_ceiling_opus_usd"]) as AgSettings) : null;
}

export async function agents(): Promise<Agent[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("ag_agents").select("*").order("sort");
  return ((data ?? []) as Agent[]).map((a) => num(a, ["monthly_cap_usd"]));
}

export async function playbooks(): Promise<Playbook[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("ag_playbooks").select("*").order("sort");
  return (data ?? []) as Playbook[];
}

export async function tasks(filter: { status?: string[]; limit?: number } = {}): Promise<Task[]> {
  const { supabase } = await loadSession();
  let q = supabase.from("ag_tasks").select("*").order("created_at", { ascending: false }).limit(filter.limit ?? 50);
  if (filter.status) q = q.in("status", filter.status);
  const { data } = await q;
  return ((data ?? []) as Task[]).map((t) => num(t, ["estimate_usd"]));
}

export async function task(id: string): Promise<{ task: Task; runs: Run[]; steps: Step[]; outputs: Output[]; children: Task[] } | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("ag_tasks").select("*").eq("id", id).maybeSingle();
  if (!data) return null;
  const [runs, outputs, children] = await Promise.all([
    supabase.from("ag_runs").select("*").eq("task_id", id).order("started_at"),
    supabase.from("ag_outputs").select("*").eq("task_id", id).order("created_at"),
    supabase.from("ag_tasks").select("*").or(`parent_id.eq.${id},handoff_from.eq.${id}`).order("created_at"),
  ]);
  const runIds = (runs.data ?? []).map((r) => r.id);
  const steps = runIds.length ? await supabase.from("ag_steps").select("*").in("run_id", runIds).order("id") : { data: [] };
  return {
    task: num(data, ["estimate_usd"]) as Task,
    runs: ((runs.data ?? []) as Run[]).map((r) => num(r, ["cost_usd"])),
    steps: (steps.data ?? []) as Step[],
    outputs: (outputs.data ?? []) as Output[],
    children: (children.data ?? []) as Task[],
  };
}

export async function outputs(filter: { status?: string[]; kind?: string[]; limit?: number } = {}): Promise<Output[]> {
  const { supabase } = await loadSession();
  let q = supabase.from("ag_outputs").select("*").order("created_at", { ascending: false }).limit(filter.limit ?? 100);
  if (filter.status) q = q.in("status", filter.status);
  if (filter.kind) q = q.in("kind", filter.kind);
  const { data } = await q;
  return (data ?? []) as Output[];
}

export async function output(id: string): Promise<{ output: Output; evidence: Evidence[]; task: Task | null } | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("ag_outputs").select("*").eq("id", id).maybeSingle();
  if (!data) return null;
  const [ev, t] = await Promise.all([
    supabase.from("ag_evidence").select("*").eq("output_id", id).order("id"),
    supabase.from("ag_tasks").select("*").eq("id", data.task_id).maybeSingle(),
  ]);
  return { output: data as Output, evidence: (ev.data ?? []) as Evidence[], task: (t.data as Task) ?? null };
}

/** Campaigns the director can link accepted drafts to (newest first). */
export async function campaignChoices(): Promise<{ id: string; name: string; status: string }[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_campaigns").select("id, name, status").neq("status", "cancelled").order("created_at", { ascending: false }).limit(200);
  return (data ?? []) as { id: string; name: string; status: string }[];
}

/** The Content drafts an accepted proposal created (one per post), in post order. */
export async function draftsFrom(outputId: string): Promise<{ id: string; title: string; campaign_id: string | null; platforms: string[] }[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase
    .from("mkt_content")
    .select("id, title, campaign_id, source_id, mkt_content_variants(platform)")
    .eq("source", "collective")
    .like("source_id", `${outputId}%`); // the C1 shape is the bare id; one row per post is "<id>:post-<n>"
  const rows = (data ?? []) as { id: string; title: string; campaign_id: string | null; source_id: string; mkt_content_variants: { platform: string }[] | null }[];
  const n = (sid: string) => Number(sid.split(":post-")[1] ?? 0);
  return rows
    .sort((a, b) => n(a.source_id) - n(b.source_id))
    .map((r) => ({ id: r.id, title: r.title, campaign_id: r.campaign_id, platforms: (r.mkt_content_variants ?? []).map((v) => v.platform) }));
}

export async function references(): Promise<Reference[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("ag_references").select("*").order("created_at");
  return (data ?? []) as Reference[];
}

/** This month's spend (Central), settled calls plus reservations still open. */
export async function spend(): Promise<{ total: number; byAgent: Record<string, number>; calls: number; searches: number; cap: number | null }> {
  const { supabase } = await loadSession();
  const now = new Date();
  const central = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit" }).format(now);
  const monthStart = `${central}-01T06:00:00Z`; // close enough for a display total; the database uses exact Central midnight
  const [{ data: rows }, { data: m }] = await Promise.all([
    supabase.from("ag_usage").select("agent_key, entry, reservation_id, cost_usd, searches, at").gte("at", monthStart).limit(10000),
    supabase.from("mkt_settings").select("ai_monthly_cap_usd").maybeSingle(),
  ]);
  const settled = new Set((rows ?? []).filter((r) => r.entry === "settle").map((r) => r.reservation_id));
  const byAgent: Record<string, number> = {};
  let total = 0, calls = 0, searches = 0;
  for (const r of rows ?? []) {
    const counts = r.entry === "settle" || (r.entry === "reserve" && !settled.has(r.reservation_id) && Date.now() - Date.parse(r.at) < 2 * 3600_000);
    if (!counts) continue;
    const c = Number(r.cost_usd);
    total += c;
    byAgent[r.agent_key] = (byAgent[r.agent_key] ?? 0) + c;
    if (r.entry === "settle") { calls += 1; searches += Number(r.searches ?? 0); }
  }
  return { total, byAgent, calls, searches, cap: m ? Number(m.ai_monthly_cap_usd) : null };
}

export async function productionsForPicker(): Promise<{ id: string; title: string }[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("productions").select("id, title").order("title");
  return (data ?? []) as { id: string; title: string }[];
}
