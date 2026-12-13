"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { loadSession, requireOwner } from "@/lib/auth/session";
import { writeBlockReason } from "@/lib/hub/env";
import { isUuid } from "@/lib/sections";
import { workerBlockReason } from "./guard.ts";
import { parseAgentLimits, parseReference, parseSettings } from "./rules.ts";

// The director's actions in Agent HQ. Each one checks again on the server
// (owner, signed in, a deployment that may write), and the database checks a
// third time: collective_decide and friends refuse anyone but the signed-in
// owner, and Row Level Security covers the settings tables.

export type ActionState = { error?: string; done?: string } | undefined;
const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

async function guard(): Promise<string | null> {
  await requireOwner();
  return writeBlockReason();
}

function dbError(error: { code?: string; message?: string } | null, fallback: string): string {
  if (!error) return fallback;
  if ((error.code === "23514" || error.code === "P0002" || error.code === "42501") && error.message && !/violates|policy|permission denied/i.test(error.message)) return error.message;
  if (error.code === "42501") return "Only the director can do that.";
  return fallback;
}

const refresh = () => revalidatePath("/collective", "layout");

/** Start a worker pass after the response is sent, when this deployment may run one. */
function kick() {
  if (workerBlockReason()) return;
  after(async () => {
    const { runTick } = await import("./worker.ts");
    await runTick({ worker: "after-request", rounds: 2 }).catch((e) => console.error(`[collective] pass failed: ${(e as Error).message}`));
  });
}

export async function askCollective(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const request = text(form.get("request"));
  if (!request) return { error: "Write what you'd like the Collective to do." };
  if (request.length > 8000) return { error: "Keep the request under 8,000 characters." };
  const production = text(form.get("production_id"));
  const playbook = text(form.get("playbook"));
  const { supabase } = await loadSession();
  const { data, error } = await supabase.rpc("collective_request", {
    p_text: request,
    p_production: isUuid(production) ? production : null,
    p_playbook: playbook || null,
    p_allow_opus: form.get("allow_opus") === "on",
  });
  if (error || !data) return { error: dbError(error, "The request couldn't be saved.") };
  kick();
  refresh();
  redirect(`/collective/tasks/${data}?asked=1`);
}

export async function decideOutput(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown proposal." };
  const decision = text(form.get("decision"));
  if (decision !== "accept" && decision !== "reject") return { error: "Choose accept or reject." };
  const edits: Record<string, unknown> = {};
  const title = text(form.get("title"));
  const original = text(form.get("original_title"));
  if (decision === "accept" && title && title !== original) {
    if (title.length > 200) return { error: "Keep the title under 200 characters." };
    edits.title = title;
    edits.name = title;
  }
  if (decision === "accept" && form.get("use_suggested_date") === "on") edits.use_suggested_date = true;
  const campaign = text(form.get("campaign_choice"));
  if (decision === "accept" && campaign) {
    if (campaign !== "new" && campaign !== "none" && !isUuid(campaign)) return { error: "Choose a campaign from the list." };
    edits.campaign_choice = campaign;
  }
  const reason = text(form.get("reason"));
  const { supabase } = await loadSession();
  const { data, error } = await supabase.rpc("collective_decide", {
    p_output: id,
    p_decision: decision,
    p_edits: Object.keys(edits).length ? edits : null,
    p_reason: reason || null,
  });
  if (error) return { error: dbError(error, "The decision couldn't be saved.") };
  if (decision === "accept") kick();
  refresh();
  revalidatePath("/marketing", "layout");
  const r = data as { promoted_table?: string | null; promoted_id?: string | null; promoted_ids?: string[] | null };
  if (decision === "reject") return { done: "Rejected. Nothing was created." };
  const n = r.promoted_ids?.length ?? 0;
  if (r.promoted_table === "mkt_content" && n > 1) return { done: `Accepted. ${n} separate drafts saved to Content, on the same campaign. Nothing was published or scheduled.` };
  const where = r.promoted_table === "mkt_content" ? "Content (as a draft)" : r.promoted_table === "mkt_campaigns" ? "Campaigns (planning)" : r.promoted_table === "mkt_ideas" ? "the Idea Bank" : "the Collective's accepted work";
  return { done: `Accepted. Saved to ${where}. Nothing was published or scheduled.` };
}

export async function taskAction(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  const action = text(form.get("action"));
  if (!isUuid(id)) return { error: "Unknown task." };
  if (!["answer", "approve_plan", "retry", "cancel"].includes(action)) return { error: "Unknown action." };
  const answer = text(form.get("answer"));
  if (action === "answer" && !answer) return { error: "Write an answer first." };
  const { supabase } = await loadSession();
  const { error } = await supabase.rpc("collective_task_action", { p_task: id, p_action: action, p_answer: answer || null });
  if (error) return { error: dbError(error, "That couldn't be done.") };
  if (action !== "cancel") kick();
  refresh();
  return { done: action === "cancel" ? "Cancelled." : action === "answer" ? "Answer sent. The task is back in the queue." : action === "approve_plan" ? "Plan approved. Its tasks are in the queue." : "Back in the queue." };
}

export async function runNow(): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const blocked = workerBlockReason();
  if (blocked) return { error: blocked };
  kick();
  return { done: "A worker pass has started. Refresh in a minute to see results." };
}

export async function saveSettings(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const parsed = parseSettings(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("ag_settings").update(parsed.value).eq("id", true).select("id");
  if (error || !data?.length) return { error: dbError(error, "Settings couldn't be saved.") };
  refresh();
  return { done: parsed.value.enabled ? "Saved. The Collective is ON." : "Saved. The Collective is off." };
}

export async function saveAgent(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const parsed = parseAgentLimits(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { key, ...value } = parsed.value;
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("ag_agents").update(value).eq("key", key).select("key");
  if (error || !data?.length) return { error: dbError(error, "The agent couldn't be saved.") };
  refresh();
  return { done: "Agent saved." };
}

export async function savePlaybook(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const key = text(form.get("key"));
  if (!/^[a-z][a-z0-9_]{1,60}$/.test(key)) return { error: "Unknown playbook." };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("ag_playbooks").update({ enabled: form.get("enabled") === "on" }).eq("key", key).select("key");
  if (error || !data?.length) return { error: dbError(error, "The playbook couldn't be saved.") };
  refresh();
  return { done: "Playbook saved." };
}

export async function saveReference(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const parsed = parseReference(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const id = text(form.get("id"));
  const { supabase } = await loadSession();
  const q = isUuid(id) ? supabase.from("ag_references").update(parsed.value).eq("id", id) : supabase.from("ag_references").insert(parsed.value);
  const { data, error } = await q.select("id");
  if (error || !data?.length) return { error: dbError(error, "The reference couldn't be saved.") };
  refresh();
  return { done: isUuid(id) ? "Reference saved." : "Reference added. Agents read it as reference only, never as approved content." };
}

/** Pre-activation checks: sign in as the runtime login, and confirm the API key (no tokens, no cost). */
export async function checkConnections(_: ActionState, form: FormData): Promise<ActionState> {
  await requireOwner();
  const { checkApiKey, checkRuntimeDb } = await import("./preflight.ts");
  const which = text(form.get("check"));
  const r = which === "key" ? await checkApiKey() : await checkRuntimeDb();
  return r.ok ? { done: r.message } : { error: r.message };
}
