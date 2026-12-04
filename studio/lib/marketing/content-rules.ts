// Campaigns, ideas, series and content: labels, form parsing and the status
// moves each person may make. Pure code (unit-tested). The database repeats
// every rule, so a tampered form can't get past them.

import { studioLocalToIso } from "../hub/casting-core.ts";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
type Entries = Iterable<[string, FormDataEntryValue | unknown]>;

function fields(entries: Entries): Map<string, string> {
  const m = new Map<string, string>();
  for (const [k, v] of entries) if (typeof v === "string" && !m.has(k)) m.set(k, v);
  return m;
}
function all(entries: Entries, key: string): string[] {
  const out: string[] = [];
  for (const [k, v] of entries) if (k === key && typeof v === "string") out.push(v);
  return out;
}
const clean = (v: string | undefined) => (v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/\r\n/g, "\n").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const optId = (v: string | undefined) => (UUID.test(clean(v)) ? clean(v).toLowerCase() : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

type Opt = { key: string; label: string };
const label = (list: readonly Opt[], key: string | null | undefined) => list.find((o) => o.key === key)?.label ?? (key ?? "");
const has = (list: readonly Opt[], key: string) => list.some((o) => o.key === key);

// ---------------------------------------------------------------------------
// Vocabularies (the same lists the database checks)
// ---------------------------------------------------------------------------

export const CAMPAIGN_TYPES = [
  { key: "studio_brand", label: "Studio Brand Campaign" },
  { key: "evergreen_editorial", label: "Evergreen Editorial Campaign" },
  { key: "original_film", label: "Original Film Campaign" },
  { key: "commercial_acquisition", label: "Commercial Client Acquisition Campaign" },
  { key: "partnership", label: "Partnership / Sponsorship Campaign" },
  { key: "press_publicity", label: "Press & Publicity Campaign" },
  { key: "community_engagement", label: "Community Engagement Campaign" },
] as const;

export const CAMPAIGN_STATUSES = [
  { key: "planning", label: "Planning", tone: "info" },
  { key: "active", label: "Active", tone: "good" },
  { key: "paused", label: "Paused", tone: "warn" },
  { key: "completed", label: "Completed", tone: "muted" },
  { key: "cancelled", label: "Cancelled", tone: "muted" },
] as const;

export const CATEGORIES = [
  { key: "studio_branding", label: "Studio branding" },
  { key: "evergreen_editorial", label: "Evergreen editorial" },
  { key: "community_engagement", label: "Community engagement" },
  { key: "film_promotion", label: "Film promotion" },
  { key: "commercial_services", label: "Commercial services" },
  { key: "partnership", label: "Partnership campaign" },
  { key: "publicity", label: "Publicity" },
  { key: "other", label: "Other (name it)" },
] as const;

export const PLATFORMS = [
  { key: "instagram", label: "Instagram" },
  { key: "tiktok", label: "TikTok" },
  { key: "echos", label: "Website / Echos" },
  { key: "newsletter", label: "Email newsletter" },
  { key: "custom", label: "Other platform" },
] as const;

export const FORMATS = [
  { key: "post", label: "Post" },
  { key: "carousel", label: "Carousel" },
  { key: "reel", label: "Reel / short video" },
  { key: "story", label: "Story" },
  { key: "video", label: "Video" },
  { key: "article", label: "Article" },
  { key: "email", label: "Email" },
  { key: "other", label: "Other" },
] as const;

export const TRACKS = [
  { key: "evergreen", label: "Evergreen" },
  { key: "film", label: "Film promotion" },
  { key: "commercial", label: "Commercial" },
] as const;

export const IDEA_STATUSES = [
  { key: "new", label: "New", tone: "info" },
  { key: "saved", label: "Saved for later", tone: "info" },
  { key: "in_series", label: "In a series", tone: "good" },
  { key: "used", label: "Made into content", tone: "good" },
  { key: "archived", label: "Archived", tone: "muted" },
] as const;

export const CONTENT_STATUSES = [
  { key: "idea", label: "Idea", tone: "muted" },
  { key: "draft", label: "Draft", tone: "info" },
  { key: "in_review", label: "In review", tone: "warn" },
  { key: "approved", label: "Approved", tone: "good" },
  { key: "ready_to_publish", label: "Ready to publish", tone: "good" },
  { key: "published", label: "Published", tone: "good" },
  { key: "archived", label: "Archived", tone: "muted" },
  { key: "rejected", label: "Rejected", tone: "bad" },
  { key: "needs_revision", label: "Needs revision", tone: "warn" },
  { key: "cancelled", label: "Cancelled", tone: "muted" },
] as const;

export type ContentStatus = (typeof CONTENT_STATUSES)[number]["key"];

export const campaignTypeLabel = (k: string | null | undefined) => label(CAMPAIGN_TYPES, k);
export const categoryLabel = (k: string | null | undefined, custom?: string | null) => (k === "other" && custom ? custom : label(CATEGORIES, k));
export const platformLabel = (k: string | null | undefined, custom?: string | null) => (k === "custom" && custom ? custom : label(PLATFORMS, k));
export const formatLabel = (k: string | null | undefined) => label(FORMATS, k);
export const trackLabel = (k: string | null | undefined) => label(TRACKS, k);
export const statusOf = <T extends readonly { key: string; label: string; tone: string }[]>(list: T, k: string) =>
  list.find((s) => s.key === k) ?? { key: k, label: k, tone: "info" };

// ---------------------------------------------------------------------------
// Status moves: what to offer each person (the database decides for real)
// ---------------------------------------------------------------------------

export type Move = { to: ContentStatus; label: string; ownerOnly?: boolean; note?: boolean; confirm?: string; quiet?: boolean };

const MOVES: Record<ContentStatus, Move[]> = {
  idea: [{ to: "draft", label: "Start drafting" }, { to: "archived", label: "Archive", quiet: true }, { to: "cancelled", label: "Cancel", quiet: true }],
  draft: [{ to: "in_review", label: "Submit for approval" }, { to: "idea", label: "Back to idea", quiet: true }, { to: "archived", label: "Archive", quiet: true }, { to: "cancelled", label: "Cancel", quiet: true }],
  in_review: [
    { to: "approved", label: "Approve", ownerOnly: true },
    { to: "needs_revision", label: "Ask for a revision", ownerOnly: true, note: true },
    { to: "rejected", label: "Reject", ownerOnly: true, note: true },
    { to: "draft", label: "Withdraw to draft", quiet: true },
    { to: "cancelled", label: "Cancel", quiet: true },
  ],
  approved: [{ to: "ready_to_publish", label: "Mark ready to publish" }, { to: "draft", label: "Back to draft", quiet: true, confirm: "Going back to draft clears your approval. Continue?" }, { to: "archived", label: "Archive", quiet: true }, { to: "cancelled", label: "Cancel", quiet: true }],
  ready_to_publish: [{ to: "approved", label: "Not ready yet", quiet: true }, { to: "draft", label: "Back to draft", quiet: true, confirm: "Going back to draft clears your approval. Continue?" }, { to: "archived", label: "Archive", quiet: true }, { to: "cancelled", label: "Cancel", quiet: true }],
  published: [{ to: "archived", label: "Archive", quiet: true }],
  needs_revision: [{ to: "in_review", label: "Submit again" }, { to: "draft", label: "Back to draft", quiet: true }, { to: "archived", label: "Archive", quiet: true }, { to: "cancelled", label: "Cancel", quiet: true }],
  rejected: [{ to: "draft", label: "Rework as a draft" }, { to: "archived", label: "Archive", quiet: true }],
  archived: [{ to: "draft", label: "Bring back as a draft" }],
  cancelled: [{ to: "draft", label: "Bring back as a draft" }],
};

/** The moves to show for an item. Owner decisions appear only for the owner. */
export function movesFor(status: string, isOwner: boolean): Move[] {
  return (MOVES[status as ContentStatus] ?? []).filter((m) => isOwner || !m.ownerOnly);
}

/** Whether moving from one status to another is ever allowed (mirrors the database). */
export function canMove(from: string, to: string): boolean {
  if (from === "ready_to_publish" && to === "published") return true;
  return (MOVES[from as ContentStatus] ?? []).some((m) => m.to === to);
}

/** Text of an item and its versions can be edited unless it is published or archived. */
export const editable = (status: string) => status !== "published" && status !== "archived";

/** A warning to show before saving an edit: editing withdraws a submission or approval. */
export function editWarning(status: string): string | null {
  if (status === "in_review") return "Saving changes withdraws the submission: it goes to Needs revision and must be submitted again.";
  if (status === "approved" || status === "ready_to_publish") return "Saving changes clears your approval: it goes to Needs revision and must be approved again.";
  return null;
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

export type CampaignDraft = {
  type: string; name: string; objective: string | null; audience: string | null; category: string | null;
  production_id: string | null; start_date: string | null; end_date: string | null; budget_usd: number | null;
  status: string; notes: string | null;
};

export function parseCampaign(entries: Entries): Parsed<CampaignDraft> {
  const m = fields(entries);
  const type = clean(m.get("type"));
  if (!has(CAMPAIGN_TYPES, type)) return { ok: false, error: "Choose a campaign type." };
  const name = clean(m.get("name")).replace(/\s+/g, " ");
  if (!name || name.length > 200) return { ok: false, error: "Give the campaign a name (up to 200 characters)." };
  const status = clean(m.get("status")) || "planning";
  if (!has(CAMPAIGN_STATUSES, status)) return { ok: false, error: "Choose a status." };
  const category = clean(m.get("category")) || null;
  if (category && !has(CATEGORIES, category)) return { ok: false, error: "Choose a category." };
  const start = clean(m.get("start_date")) || null;
  const end = clean(m.get("end_date")) || null;
  if ((start && !validDate(start)) || (end && !validDate(end))) return { ok: false, error: "Enter dates as dates." };
  if (start && end && end < start) return { ok: false, error: "The campaign can't end before it starts." };
  const budgetRaw = clean(m.get("budget_usd")).replace(/[$,\s]/g, "");
  let budget: number | null = null;
  if (budgetRaw) {
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(budgetRaw)) return { ok: false, error: "Budget: enter an amount in dollars, like 500 or 1250.50." };
    budget = Number(budgetRaw);
  }
  const objective = clean(m.get("objective"));
  const audience = clean(m.get("audience"));
  const notes = clean(m.get("notes"));
  if (objective.length > 2000 || audience.length > 2000) return { ok: false, error: "Keep the objective and audience under 2,000 characters each." };
  if (notes.length > 10000) return { ok: false, error: "Notes are too long (up to 10,000 characters)." };
  return {
    ok: true,
    value: {
      type, name, status, category, start_date: start, end_date: end, budget_usd: budget,
      objective: objective || null, audience: audience || null, notes: notes || null,
      production_id: optId(m.get("production_id")),
    },
  };
}

export type SeriesDraft = { name: string; pillar_id: string | null; description: string | null; cadence: string | null; platforms: string[]; template_notes: string | null };

function platformList(entries: Entries): string[] {
  const out: string[] = [];
  for (const p of all(entries, "platforms")) if (has(PLATFORMS, p) && !out.includes(p)) out.push(p);
  return out;
}

export function parseSeries(entries: Entries): Parsed<SeriesDraft> {
  const list = [...entries];
  const m = fields(list);
  const name = clean(m.get("name")).replace(/\s+/g, " ");
  if (!name || name.length > 200) return { ok: false, error: "Give the series a name (up to 200 characters)." };
  const description = clean(m.get("description"));
  const cadence = clean(m.get("cadence")).slice(0, 100);
  const template = clean(m.get("template_notes"));
  if (description.length > 5000 || template.length > 10000) return { ok: false, error: "The description or template notes are too long." };
  return {
    ok: true,
    value: { name, pillar_id: optId(m.get("pillar_id")), description: description || null, cadence: cadence || null, platforms: platformList(list), template_notes: template || null },
  };
}

export function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n#]+/)) {
    const t = clean(part).toLowerCase().replace(/\s+/g, " ").slice(0, 40);
    if (t && !seen.has(t)) { seen.add(t); out.push(t); }
  }
  return out.slice(0, 20);
}

export type IdeaDraft = {
  title: string; hook: string | null; description: string | null; pillar_id: string | null; category: string | null;
  track: string; tags: string[]; platforms: string[]; formats: string | null; visual_direction: string | null;
  status: string; series_id: string | null; campaign_id: string | null;
};

export function parseIdea(entries: Entries): Parsed<IdeaDraft> {
  const list = [...entries];
  const m = fields(list);
  const title = clean(m.get("title")).replace(/\s+/g, " ");
  if (!title || title.length > 200) return { ok: false, error: "Give the idea a title (up to 200 characters)." };
  const track = clean(m.get("track")) || "evergreen";
  if (!has(TRACKS, track)) return { ok: false, error: "Choose a track." };
  const status = clean(m.get("status")) || "new";
  if (!has(IDEA_STATUSES, status)) return { ok: false, error: "Choose a status." };
  const category = clean(m.get("category")) || null;
  if (category && !has(CATEGORIES, category)) return { ok: false, error: "Choose a category." };
  const hook = clean(m.get("hook"));
  const description = clean(m.get("description"));
  const formats = clean(m.get("formats"));
  const visual = clean(m.get("visual_direction"));
  if (hook.length > 500) return { ok: false, error: "Keep the hook under 500 characters." };
  if (description.length > 5000) return { ok: false, error: "The description is too long (up to 5,000 characters)." };
  if (formats.length > 300 || visual.length > 2000) return { ok: false, error: "The formats or visual direction are too long." };
  return {
    ok: true,
    value: {
      title, track, status, category, hook: hook || null, description: description || null,
      pillar_id: optId(m.get("pillar_id")), series_id: optId(m.get("series_id")), campaign_id: optId(m.get("campaign_id")),
      tags: parseTags(m.get("tags") ?? ""), platforms: platformList(list), formats: formats || null, visual_direction: visual || null,
    },
  };
}

export type ContentDraft = {
  title: string; category: string; custom_category: string | null; pillar_id: string | null; series_id: string | null;
  campaign_id: string | null; production_id: string | null; planned_at: string | null; deadline: string | null; notes: string | null;
};

export function parseContent(entries: Entries): Parsed<ContentDraft> {
  const m = fields(entries);
  const title = clean(m.get("title")).replace(/\s+/g, " ");
  if (!title || title.length > 200) return { ok: false, error: "Give the content a title (up to 200 characters)." };
  const category = clean(m.get("category")) || "evergreen_editorial";
  if (!has(CATEGORIES, category)) return { ok: false, error: "Choose a category." };
  const custom = clean(m.get("custom_category")).replace(/\s+/g, " ");
  if (category === "other" && !custom) return { ok: false, error: "Name the custom category." };
  if (custom.length > 80) return { ok: false, error: "Keep the custom category under 80 characters." };
  const plannedRaw = clean(m.get("planned_at"));
  const planned = plannedRaw ? studioLocalToIso(plannedRaw) : null;
  if (plannedRaw && !planned) return { ok: false, error: "Enter the planned date and time as a date and a time." };
  const deadline = clean(m.get("deadline")) || null;
  if (deadline && !validDate(deadline)) return { ok: false, error: "Enter the deadline as a date." };
  const notes = clean(m.get("notes"));
  if (notes.length > 10000) return { ok: false, error: "Notes are too long (up to 10,000 characters)." };
  return {
    ok: true,
    value: {
      title, category, custom_category: category === "other" ? custom : null,
      pillar_id: optId(m.get("pillar_id")), series_id: optId(m.get("series_id")), campaign_id: optId(m.get("campaign_id")),
      production_id: optId(m.get("production_id")), planned_at: planned, deadline, notes: notes || null,
    },
  };
}

export const VARIANT_TEXT = [
  { name: "caption", label: "Caption", max: 5000, rows: 4 },
  { name: "script", label: "Script / voiceover", max: 20000, rows: 4 },
  { name: "carousel_outline", label: "Carousel outline (one slide per line)", max: 10000, rows: 4 },
  { name: "hashtags", label: "Hashtags", max: 2000, rows: 1 },
  { name: "cta", label: "Call to action", max: 500, rows: 1 },
  { name: "media_notes", label: "Media (files, Drive or Canva links, shot notes)", max: 5000, rows: 2 },
] as const;

export type VariantDraft = { platform: string; custom_platform: string | null; format: string | null } & Record<(typeof VARIANT_TEXT)[number]["name"], string | null>;

export function parseVariant(entries: Entries): Parsed<VariantDraft> {
  const m = fields(entries);
  const platform = clean(m.get("platform"));
  if (!has(PLATFORMS, platform)) return { ok: false, error: "Choose a platform." };
  const custom = clean(m.get("custom_platform")).replace(/\s+/g, " ");
  if (platform === "custom" && !custom) return { ok: false, error: "Name the platform." };
  if (custom.length > 80) return { ok: false, error: "Keep the platform name under 80 characters." };
  const format = clean(m.get("format")) || null;
  if (format && !has(FORMATS, format)) return { ok: false, error: "Choose a format." };
  const out: Record<string, string | null> = {};
  for (const f of VARIANT_TEXT) {
    const v = clean(m.get(f.name));
    if (v.length > f.max) return { ok: false, error: `${f.label} is too long (up to ${f.max.toLocaleString("en-US")} characters).` };
    out[f.name] = v || null;
  }
  return { ok: true, value: { platform, custom_platform: platform === "custom" ? custom : null, format, ...out } as VariantDraft };
}

/** A public post link: https only, no spaces. */
export function parsePublicUrl(raw: string): string | null {
  const v = clean(raw);
  if (!/^https:\/\/[^\s]+$/i.test(v) || v.length > 1000) return null;
  try { return new URL(v).protocol === "https:" ? v : null; } catch { return null; }
}

// ---------------------------------------------------------------------------
// Content list filters (from the address bar)
// ---------------------------------------------------------------------------

export type ContentFilters = { q: string; status: string; category: string; platform: string; campaign: string; series: string; pillar: string; sort: "planned" | "updated" | "title" };

export function parseFilters(sp: Record<string, string | string[] | undefined>): ContentFilters {
  const one = (k: string) => { const v = sp[k]; return clean(Array.isArray(v) ? v[0] : v); };
  const sortRaw = one("sort");
  return {
    q: one("q").slice(0, 100),
    status: CONTENT_STATUSES.some((s) => s.key === one("status")) || one("status") === "open" ? one("status") : "",
    category: has(CATEGORIES, one("category")) ? one("category") : "",
    platform: has(PLATFORMS, one("platform")) ? one("platform") : "",
    campaign: optId(one("campaign")) ?? "",
    series: optId(one("series")) ?? "",
    pillar: optId(one("pillar")) ?? "",
    sort: sortRaw === "updated" || sortRaw === "title" ? sortRaw : "planned",
  };
}

/** Statuses counted as "open" work (not finished, not shelved). */
export const OPEN_STATUSES: readonly ContentStatus[] = ["idea", "draft", "in_review", "approved", "ready_to_publish", "needs_revision"];

/** Escapes text for a PostgREST ilike filter (% and _ are wildcards; commas and brackets split filters). */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/[,()]/g, " ")}%`;
}
