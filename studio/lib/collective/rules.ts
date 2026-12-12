// BLEUSKM Collective: what the Agent HQ forms may save, and labels. Pure code
// (unit-tested). The database repeats every limit.

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
type Entries = Iterable<[string, FormDataEntryValue | unknown]>;

function fields(entries: Entries): Map<string, string> {
  const m = new Map<string, string>();
  for (const [k, v] of entries) if (typeof v === "string" && !m.has(k)) m.set(k, v);
  return m;
}
const clean = (v: string | undefined) => (v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
const money = (v: string | undefined, min: number, max: number): number | null => {
  const n = Number(clean(v).replace(/^\$/, ""));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
};
const int = (v: string | undefined, min: number, max: number): number | null => {
  const n = Number(clean(v));
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export type SettingsInput = {
  enabled: boolean; max_concurrent: number; plan_threshold_usd: number; run_ceiling_usd: number; run_ceiling_opus_usd: number;
  briefing_enabled: boolean; briefing_hour: number; max_attempts: number; requests_per_minute: number;
};

export function parseSettings(entries: Entries): Parsed<SettingsInput> {
  const f = fields(entries);
  const max_concurrent = int(f.get("max_concurrent"), 1, 10);
  const plan_threshold_usd = money(f.get("plan_threshold_usd"), 0, 100);
  const run_ceiling_usd = money(f.get("run_ceiling_usd"), 0, 100);
  const run_ceiling_opus_usd = money(f.get("run_ceiling_opus_usd"), 0, 100);
  const briefing_hour = int(f.get("briefing_hour"), 0, 23);
  const max_attempts = int(f.get("max_attempts"), 1, 10);
  const requests_per_minute = int(f.get("requests_per_minute"), 1, 120);
  if (max_concurrent === null) return { ok: false, error: "Tasks at once must be 1 to 10." };
  if (plan_threshold_usd === null || run_ceiling_usd === null || run_ceiling_opus_usd === null) return { ok: false, error: "Dollar limits must be between $0 and $100." };
  if (briefing_hour === null) return { ok: false, error: "Briefing hour must be 0 to 23." };
  if (max_attempts === null) return { ok: false, error: "Attempts must be 1 to 10." };
  if (requests_per_minute === null) return { ok: false, error: "Requests per minute must be 1 to 120." };
  return {
    ok: true,
    value: {
      enabled: f.get("enabled") === "on", max_concurrent, plan_threshold_usd, run_ceiling_usd, run_ceiling_opus_usd,
      briefing_enabled: f.get("briefing_enabled") === "on", briefing_hour, max_attempts, requests_per_minute,
    },
  };
}

export function parseAgentLimits(entries: Entries): Parsed<{ key: string; enabled: boolean; monthly_cap_usd: number; daily_task_cap: number }> {
  const f = fields(entries);
  const key = clean(f.get("key"));
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(key)) return { ok: false, error: "Unknown agent." };
  const cap = money(f.get("monthly_cap_usd"), 0, 1000);
  const daily = int(f.get("daily_task_cap"), 0, 500);
  if (cap === null) return { ok: false, error: "The monthly cap must be $0 to $1,000." };
  if (daily === null) return { ok: false, error: "Tasks per day must be 0 to 500." };
  return { ok: true, value: { key, enabled: f.get("enabled") === "on", monthly_cap_usd: cap, daily_task_cap: daily } };
}

export const REFERENCE_ORIGINS = [
  { key: "director", label: "The director" },
  { key: "rocky", label: "Rocky / Research Intelligence" },
  { key: "other", label: "Other" },
] as const;
export const REFERENCE_KINDS = [
  { key: "framework", label: "Framework" },
  { key: "competitive_analysis", label: "Competitive analysis" },
  { key: "editorial_concept", label: "Editorial concept" },
  { key: "research", label: "Research" },
  { key: "other", label: "Other" },
] as const;

export function parseReference(entries: Entries): Parsed<{ title: string; origin: string; kind: string; body: string; source_url: string | null; received_on: string | null; active: boolean }> {
  const f = fields(entries);
  const title = clean(f.get("title"));
  const body = (f.get("body") ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
  const origin = clean(f.get("origin"));
  const kind = clean(f.get("kind"));
  const url = clean(f.get("source_url"));
  const received = clean(f.get("received_on"));
  if (!title || title.length > 200) return { ok: false, error: "Give it a title (up to 200 characters)." };
  if (!body || body.length > 100_000) return { ok: false, error: "Paste the text (up to 100,000 characters)." };
  if (!REFERENCE_ORIGINS.some((o) => o.key === origin)) return { ok: false, error: "Choose where it came from." };
  if (!REFERENCE_KINDS.some((k) => k.key === kind)) return { ok: false, error: "Choose what kind of reference it is." };
  if (url && (!/^https:\/\/\S+$/.test(url) || url.length > 1000)) return { ok: false, error: "The link must start with https://." };
  if (received && !/^\d{4}-\d{2}-\d{2}$/.test(received)) return { ok: false, error: "Use a real date." };
  return { ok: true, value: { title, origin, kind, body, source_url: url || null, received_on: received || null, active: f.get("active") !== "off" } };
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export const TASK_STATUS: Readonly<Record<string, { label: string; tone: string }>> = {
  queued: { label: "Queued", tone: "info" },
  running: { label: "Working", tone: "info" },
  waiting: { label: "Question for you", tone: "warn" },
  blocked: { label: "Waiting on an earlier step", tone: "muted" },
  awaiting_approval: { label: "Plan needs your OK", tone: "warn" },
  paused_budget: { label: "Paused: spending limit", tone: "warn" },
  done: { label: "Done", tone: "good" },
  failed: { label: "Failed", tone: "bad" },
  cancelled: { label: "Cancelled", tone: "muted" },
};
export const OUTPUT_STATUS: Readonly<Record<string, { label: string; tone: string }>> = {
  pending: { label: "Waiting for you", tone: "warn" },
  accepted: { label: "Accepted", tone: "good" },
  edited_accepted: { label: "Accepted with edits", tone: "good" },
  rejected: { label: "Rejected", tone: "muted" },
  superseded: { label: "Superseded", tone: "muted" },
  expired: { label: "Expired", tone: "muted" },
  duplicate: { label: "Possible duplicate", tone: "warn" },
};
export const KIND_LABEL: Readonly<Record<string, string>> = {
  briefing: "Briefing",
  idea: "Idea",
  campaign_concept: "Campaign concept",
  content_draft: "Content draft",
  treatment: "Treatment",
  scene_analysis: "THE ARCHIVE study",
  director_note: "Director-note draft",
  artist_spotlight: "Artist spotlight",
  source_ledger: "Source ledger",
};
export const LINE_LABEL: Readonly<Record<string, string>> = {
  originals: "BLEUSKM Originals",
  for_hire: "BLEUSKM For Hire",
  editorial: "Editorial",
  studio: "Studio",
};
export const CLAIM_LABEL: Readonly<Record<string, string>> = {
  historical_fact: "Historical fact",
  artistic_interpretation: "Artistic interpretation",
  speculative_concept: "Speculative concept",
};
/** Where an accepted proposal of this kind goes. */
export const DESTINATION: Readonly<Record<string, string>> = {
  idea: "the Idea Bank (status New)",
  campaign_concept: "Campaigns (status Planning), with its starter ideas in the Idea Bank",
  content_draft: "Content: one separate Draft per post, each still needing your normal approval",
};
export const statusOf = (map: Readonly<Record<string, { label: string; tone: string }>>, k: string) => map[k] ?? { label: k, tone: "muted" };
