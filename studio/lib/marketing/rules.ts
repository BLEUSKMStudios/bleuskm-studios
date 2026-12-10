// Marketing & Publicity rules. Pure code (unit-tested): what the forms may
// save, the access presets, and the AI model choices. The database repeats
// every limit, so a tampered form can't get past them.

import type { AccessLevel, SectionKey } from "../sections.ts";
import type { Grant } from "../hub/access.ts";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

type Entries = Iterable<[string, FormDataEntryValue | unknown]>;

function fields(entries: Entries): Map<string, string> {
  const m = new Map<string, string>();
  for (const [k, v] of entries) if (typeof v === "string" && !m.has(k)) m.set(k, v);
  return m;
}

const clean = (v: string | undefined) => (v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();

// ---------------------------------------------------------------------------
// AI models (used from PR 1F; chosen here so the cap and routing are set first)
// ---------------------------------------------------------------------------

export type ModelChoice = { id: string; label: string; price: string; use: string };

/** Current Claude models and list prices (USD per million tokens, checked Dec 3, 2026). */
export const MODEL_CHOICES: readonly ModelChoice[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", price: "$4 in / $20 out", use: "Deepest reasoning and best writing" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", price: "$2 in / $10 out", use: "Strong writing at half the price" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", price: "$0.10 in / $0.50 out", use: "Fast and very low cost" },
];

export const AI_ROLES = [
  { key: "ai_model_routine", label: "Routine drafts", help: "Captions, hooks, hashtags, idea lists, tone variants, repurposing, follow-ups." },
  { key: "ai_model_complex", label: "Complex work", help: "Creative strategy, high-value pitches, proposals, and research that needs deeper reasoning." },
  { key: "ai_model_utility", label: "Sorting and scoring", help: "Relevance scores, duplicate checks and short classifications." },
] as const;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type MarketingSettings = {
  posting_target_min: number;
  posting_target_max: number;
  idea_bank_threshold: number;
  ai_monthly_cap_usd: number;
  ai_model_routine: string;
  ai_model_complex: string;
  ai_model_utility: string;
  research_scheduled: boolean;
  research_max_runs_per_day: number;
  research_max_searches_per_run: number;
  research_max_searches_per_month: number;
  research_max_usd_per_run: number;
  research_max_usd_per_month: number;
  priority_markets: string[];
  include_nationwide_travel: boolean;
};

function int(m: Map<string, string>, key: string, label: string, min: number, max: number): number | string {
  const raw = clean(m.get(key));
  if (!/^\d+$/.test(raw)) return `${label}: enter a whole number.`;
  const n = Number(raw);
  if (n < min || n > max) return `${label}: enter a number from ${min} to ${max}.`;
  return n;
}

function money(m: Map<string, string>, key: string, label: string, max: number): number | string {
  const raw = clean(m.get(key)).replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return `${label}: enter an amount in dollars, like 30 or 12.50.`;
  const n = Number(raw);
  if (n > max) return `${label}: the most allowed is $${max}.`;
  return n;
}

/** Splits markets typed one per line (or separated by semicolons). */
export function parseMarkets(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\n;]+/)) {
    const m = clean(part).replace(/\s+/g, " ").slice(0, 100);
    if (m && !seen.has(m.toLowerCase())) { seen.add(m.toLowerCase()); out.push(m); }
  }
  return out.slice(0, 20);
}

export function parseSettings(entries: Entries): Parsed<MarketingSettings> {
  const m = fields(entries);
  const n = {
    posting_target_min: int(m, "posting_target_min", "Posts per week (fewest)", 0, 50),
    posting_target_max: int(m, "posting_target_max", "Posts per week (most)", 0, 50),
    idea_bank_threshold: int(m, "idea_bank_threshold", "Idea bank minimum", 0, 500),
    ai_monthly_cap_usd: money(m, "ai_monthly_cap_usd", "Monthly AI cap", 10000),
    research_max_runs_per_day: int(m, "research_max_runs_per_day", "Research runs per day", 0, 24),
    research_max_searches_per_run: int(m, "research_max_searches_per_run", "Searches per run", 0, 100),
    research_max_searches_per_month: int(m, "research_max_searches_per_month", "Searches per month", 0, 10000),
    research_max_usd_per_run: money(m, "research_max_usd_per_run", "Spending per run", 100),
    research_max_usd_per_month: money(m, "research_max_usd_per_month", "Research spending per month", 10000),
  };
  for (const v of Object.values(n)) if (typeof v === "string") return { ok: false, error: v };
  const num = n as Record<keyof typeof n, number>;
  const models: Record<string, string> = {};
  for (const r of AI_ROLES) {
    const id = clean(m.get(r.key));
    if (!MODEL_CHOICES.some((c) => c.id === id)) return { ok: false, error: `${r.label}: choose a model from the list.` };
    models[r.key] = id;
  }
  if (num.posting_target_min > num.posting_target_max) return { ok: false, error: "The fewest posts per week can't be more than the most." };
  if (num.research_max_usd_per_month > num.ai_monthly_cap_usd) return { ok: false, error: "Research spending per month can't be more than the whole monthly AI cap." };
  if (num.research_max_usd_per_run > num.research_max_usd_per_month) return { ok: false, error: "Spending per run can't be more than research spending per month." };
  if (num.research_max_searches_per_run > num.research_max_searches_per_month) return { ok: false, error: "Searches per run can't be more than searches per month." };
  const markets = parseMarkets(m.get("priority_markets") ?? "");
  return {
    ok: true,
    value: {
      ...num,
      ai_model_routine: models.ai_model_routine,
      ai_model_complex: models.ai_model_complex,
      ai_model_utility: models.ai_model_utility,
      research_scheduled: m.get("research_scheduled") === "on",
      priority_markets: markets,
      include_nationwide_travel: m.get("include_nationwide_travel") === "on",
    },
  };
}

// ---------------------------------------------------------------------------
// Brand Intelligence
// ---------------------------------------------------------------------------

export const BRAND_FIELDS = [
  { name: "identity", label: "Studio identity", max: 5000, required: true, rows: 6, help: "Who BLEUSKM is and what its work combines. Every AI draft starts here." },
  { name: "voice", label: "Voice and tone", max: 5000, rows: 3, help: "How the studio sounds." },
  { name: "visual_identity", label: "Visual identity", max: 5000, rows: 3, help: "Looks, palettes, aesthetics, references for imagery." },
  { name: "services", label: "Services", max: 5000, rows: 3, help: "What the studio offers clients." },
  { name: "audiences", label: "Target audiences", max: 5000, rows: 3, help: "Who the work and the marketing are for." },
  { name: "creative_references", label: "Creative references", max: 5000, rows: 3, help: "Artists, films, photographers, eras, movements." },
  { name: "prohibited", label: "Never do", max: 5000, rows: 3, help: "Approaches that dilute the brand." },
  { name: "instructions", label: "Standing instructions", max: 10000, rows: 4, help: "Reusable instructions every AI draft must follow." },
] as const;

export type BrandField = (typeof BRAND_FIELDS)[number]["name"];
export type BrandDraft = Record<BrandField, string | null> & { change_note: string | null };

export function parseBrand(entries: Entries): Parsed<BrandDraft> {
  const m = fields(entries);
  const out: Record<string, string | null> = {};
  for (const f of BRAND_FIELDS) {
    const v = clean(m.get(f.name)).replace(/\r\n/g, "\n");
    if (v.length > f.max) return { ok: false, error: `${f.label} is too long (up to ${f.max.toLocaleString("en-US")} characters).` };
    if ("required" in f && f.required && !v) return { ok: false, error: `${f.label} can't be empty.` };
    out[f.name] = v || null;
  }
  out.change_note = clean(m.get("change_note")).slice(0, 500) || null;
  return { ok: true, value: out as BrandDraft };
}

/** True when a draft is the same as the version it started from (nothing to save). */
export function sameBrand(a: Partial<BrandDraft>, b: Partial<BrandDraft>): boolean {
  return BRAND_FIELDS.every((f) => (a[f.name] ?? null) === (b[f.name] ?? null));
}

// ---------------------------------------------------------------------------
// Pillars
// ---------------------------------------------------------------------------

export type PillarDraft = { name: string; description: string | null; examples: string | null; color: string; sort: number };

export function parsePillar(entries: Entries): Parsed<PillarDraft> {
  const m = fields(entries);
  const name = clean(m.get("name")).replace(/\s+/g, " ");
  if (!name || name.length > 80) return { ok: false, error: "Give the pillar a name (up to 80 characters)." };
  const description = clean(m.get("description"));
  const examples = clean(m.get("examples"));
  if (description.length > 2000 || examples.length > 2000) return { ok: false, error: "Keep the description and examples under 2,000 characters each." };
  const color = clean(m.get("color")).toLowerCase() || "#daaf37";
  if (!/^#[0-9a-f]{6}$/.test(color)) return { ok: false, error: "Choose a color." };
  const sortRaw = clean(m.get("sort"));
  const sort = /^\d{1,5}$/.test(sortRaw) ? Math.min(Number(sortRaw), 10000) : 0;
  return { ok: true, value: { name, description: description || null, examples: examples || null, color, sort } };
}

// ---------------------------------------------------------------------------
// Access presets: shortcuts that fill the three Marketing & Publicity cells
// of the Studio-level row. They never touch other sections, never per
// production, and never give approval powers (approval is the owner's alone).
// ---------------------------------------------------------------------------

export type PresetLevels = Record<"marketing" | "business_dev" | "publicity", AccessLevel | "none">;
export type Preset = { key: string; label: string; summary: string; levels: PresetLevels };

export const ACCESS_PRESETS: readonly Preset[] = [
  { key: "marketing_manager", label: "Marketing Manager", summary: "Edit Marketing and Publicity, view Business Development.",
    levels: { marketing: "edit", publicity: "edit", business_dev: "view" } },
  { key: "social_media_manager", label: "Social Media Manager", summary: "Edit Marketing.",
    levels: { marketing: "edit", publicity: "none", business_dev: "none" } },
  { key: "content_creator", label: "Content Creator", summary: "Edit Marketing (drafts only; approval stays with you).",
    levels: { marketing: "edit", publicity: "none", business_dev: "none" } },
  { key: "publicist", label: "Publicist", summary: "Edit Publicity, view Marketing.",
    levels: { marketing: "view", publicity: "edit", business_dev: "none" } },
  { key: "business_development", label: "Business Development Coordinator", summary: "Edit Business Development, view Marketing.",
    levels: { marketing: "view", publicity: "none", business_dev: "edit" } },
  { key: "read_only_producer", label: "Read-only Producer", summary: "View all three.",
    levels: { marketing: "view", publicity: "view", business_dev: "view" } },
  { key: "none", label: "No Marketing & Publicity access", summary: "Removes the three Studio-level cells.",
    levels: { marketing: "none", publicity: "none", business_dev: "none" } },
];

export function presetByKey(key: string): Preset | null {
  return ACCESS_PRESETS.find((p) => p.key === key) ?? null;
}

/**
 * The grants a person should hold after applying a preset: every existing
 * grant is kept, except the three Studio-level Marketing & Publicity cells,
 * which take the preset's levels.
 */
export function withPreset(current: readonly Grant[], preset: Preset): Grant[] {
  const keys = Object.keys(preset.levels) as SectionKey[];
  const kept = current
    .filter((g) => !(g.production_id === null && keys.includes(g.section_key as SectionKey)))
    .map((g) => ({ production_id: g.production_id, section_key: g.section_key, level: g.level }));
  for (const k of keys) {
    const level = preset.levels[k as keyof PresetLevels];
    if (level !== "none") kept.push({ production_id: null, section_key: k, level });
  }
  return kept;
}

// ---------------------------------------------------------------------------
// The department's modules and where each one is in the plan (shown on HQ).
// ---------------------------------------------------------------------------

export type ModuleStatus = { key: string; title: string; section: SectionKey; pr: string; ready: boolean; href?: string; what: string };

export const DEPARTMENT_MODULES: readonly ModuleStatus[] = [
  { key: "hq", title: "Marketing HQ", section: "marketing", pr: "1A", ready: true, href: "/marketing", what: "This overview." },
  { key: "brand", title: "Brand Intelligence & pillars", section: "marketing", pr: "1A", ready: true, href: "/marketing/brand", what: "Studio identity, voice, services, audiences and content pillars, versioned." },
  { key: "campaigns", title: "Campaigns, Idea Bank, series & content", section: "marketing", pr: "1B", ready: true, href: "/marketing/content", what: "Seven campaign types, ideas, series, content items, director approval." },
  { key: "calendar", title: "Content Studio calendar", section: "marketing", pr: "1C", ready: true, href: "/marketing/calendar", what: "Month, week, list and campaign timeline views with drag and drop." },
  { key: "assets", title: "Asset Library", section: "marketing", pr: "1D", ready: true, href: "/marketing/assets", what: "Private uploads, Drive and Canva links, production files, provenance, rights, credits and versions. Director only for now." },
  { key: "publishing", title: "Publishing Hub & social analytics", section: "marketing", pr: "1E", ready: false, what: "Manual publishing with proof, newsletter hand-off, manual metrics." },
  { key: "lab", title: "Creative Lab (AI)", section: "marketing", pr: "1F", ready: false, what: "AI ideas and drafts within your cap; needs the Anthropic key." },
  { key: "clients", title: "Clients & Deals", section: "business_dev", pr: "2A–2C", ready: false, what: "Leads, website inquiries, outreach, proposals, deals and revenue." },
  { key: "radar", title: "Opportunity Radar", section: "business_dev", pr: "2B", ready: false, what: "Source-backed opportunities, Fly-Out filter, ranking and deadlines." },
  { key: "press", title: "Press & Publicity", section: "publicity", pr: "2D", ready: false, what: "Press contacts, releases, coverage, interviews and EPKs." },
  { key: "growth", title: "Growth Intelligence", section: "marketing", pr: "1E / 2E / 3B", ready: false, what: "Social and business reports, monthly report." },
];
