import "server-only";

import { loadSession } from "@/lib/auth/session";
import { likePattern, OPEN_STATUSES, type ContentFilters } from "./content-rules.ts";

// Reads for campaigns, ideas, series and content. Row Level Security decides
// what comes back.

export type Named = { id: string; name: string };

export type CampaignRow = {
  id: string; type: string; name: string; objective: string | null; audience: string | null; category: string | null;
  production_id: string | null; start_date: string | null; end_date: string | null; budget_usd: number | null;
  status: string; notes: string | null; created_at: string; updated_at: string;
  production: { title: string; slug: string } | null;
};

const CAMPAIGN_COLS = "id, type, name, objective, audience, category, production_id, start_date, end_date, budget_usd, status, notes, created_at, updated_at, production:production_id (title, slug)";

export async function campaigns(): Promise<CampaignRow[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_campaigns").select(CAMPAIGN_COLS).order("start_date", { ascending: false, nullsFirst: true }).order("created_at", { ascending: false }).limit(500);
  return ((data ?? []) as unknown as CampaignRow[]).map((c) => ({ ...c, budget_usd: c.budget_usd === null ? null : Number(c.budget_usd) }));
}

export async function campaign(id: string): Promise<CampaignRow | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_campaigns").select(CAMPAIGN_COLS).eq("id", id).maybeSingle();
  if (!data) return null;
  const c = data as unknown as CampaignRow;
  return { ...c, budget_usd: c.budget_usd === null ? null : Number(c.budget_usd) };
}

export type CampaignLink = { id: string; note: string | null; contact: { id: string; full_name: string; email: string | null } | null; email: { id: string; name: string; status: string } | null };

export async function campaignLinks(campaignId: string): Promise<CampaignLink[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_campaign_links")
    .select("id, note, contact:contact_id (id, full_name, email), email:email_campaign_id (id, name, status)")
    .eq("campaign_id", campaignId).order("created_at");
  return (data ?? []) as unknown as CampaignLink[];
}

/** Choices for linking: contacts and email campaigns the person can see. */
export async function linkChoices(): Promise<{ contacts: { id: string; label: string }[]; emails: Named[] }> {
  const { supabase } = await loadSession();
  const [{ data: contacts }, { data: emails }] = await Promise.all([
    supabase.from("contacts").select("id, full_name, email, company").order("full_name").limit(2000),
    supabase.from("campaigns").select("id, name").order("created_at", { ascending: false }).limit(200),
  ]);
  return {
    contacts: ((contacts ?? []) as { id: string; full_name: string; email: string | null; company: string | null }[])
      .map((c) => ({ id: c.id, label: [c.full_name, c.company, c.email].filter(Boolean).join(" · ") })),
    emails: (emails ?? []) as Named[],
  };
}

export type SeriesRow = {
  id: string; name: string; pillar_id: string | null; description: string | null; cadence: string | null;
  platforms: string[]; template_notes: string | null; active: boolean; created_at: string;
};

export async function seriesList(): Promise<SeriesRow[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_series").select("id, name, pillar_id, description, cadence, platforms, template_notes, active, created_at").order("active", { ascending: false }).order("name");
  return (data ?? []) as SeriesRow[];
}

export async function series(id: string): Promise<SeriesRow | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_series").select("id, name, pillar_id, description, cadence, platforms, template_notes, active, created_at").eq("id", id).maybeSingle();
  return (data as SeriesRow | null) ?? null;
}

export type IdeaRow = {
  id: string; title: string; hook: string | null; description: string | null; pillar_id: string | null; category: string | null;
  track: string; tags: string[]; platforms: string[]; formats: string | null; visual_direction: string | null; origin: string;
  status: string; series_id: string | null; campaign_id: string | null; created_at: string; updated_at: string;
};

const IDEA_COLS = "id, title, hook, description, pillar_id, category, track, tags, platforms, formats, visual_direction, origin, status, series_id, campaign_id, created_at, updated_at";

export type IdeaFilters = { q: string; status: string; track: string; pillar: string };

export async function ideas(f: IdeaFilters): Promise<IdeaRow[]> {
  const { supabase } = await loadSession();
  let q = supabase.from("mkt_ideas").select(IDEA_COLS);
  if (f.status === "all") { /* everything */ } else if (f.status) q = q.eq("status", f.status); else q = q.neq("status", "archived");
  if (f.track) q = q.eq("track", f.track);
  if (f.pillar) q = q.eq("pillar_id", f.pillar);
  if (f.q) { const p = likePattern(f.q); q = q.or(`title.ilike.${p},hook.ilike.${p},description.ilike.${p}`); }
  const { data } = await q.order("created_at", { ascending: false }).limit(500);
  return (data ?? []) as IdeaRow[];
}

export async function idea(id: string): Promise<IdeaRow | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_ideas").select(IDEA_COLS).eq("id", id).maybeSingle();
  return (data as IdeaRow | null) ?? null;
}

/** Unused ideas (new or saved), compared with the owner's idea-bank minimum on HQ. */
export async function unusedIdeaCount(): Promise<number> {
  const { supabase } = await loadSession();
  const { count } = await supabase.from("mkt_ideas").select("id", { count: "exact", head: true }).in("status", ["new", "saved"]);
  return count ?? 0;
}

export type ContentRow = {
  id: string; title: string; category: string; custom_category: string | null; pillar_id: string | null; series_id: string | null;
  campaign_id: string | null; idea_id: string | null; production_id: string | null; status: string; planned_at: string | null;
  deadline: string | null; notes: string | null; review_note: string | null; submitted_at: string | null; approved_at: string | null;
  approved_by: string | null; published_at: string | null; published_url: string | null; created_at: string; updated_at: string;
  variants: { platform: string; custom_platform: string | null }[];
};

const CONTENT_COLS = "id, title, category, custom_category, pillar_id, series_id, campaign_id, idea_id, production_id, status, planned_at, deadline, notes, review_note, submitted_at, approved_at, approved_by, published_at, published_url, created_at, updated_at, variants:mkt_content_variants (platform, custom_platform)";

export async function contentList(f: Partial<ContentFilters> & { limit?: number } = {}): Promise<ContentRow[]> {
  const { supabase } = await loadSession();
  const cols = f.platform ? CONTENT_COLS.replace("variants:mkt_content_variants (", "variants:mkt_content_variants!inner (") : CONTENT_COLS;
  let q = supabase.from("mkt_content").select(cols);
  if (f.status === "open") q = q.in("status", OPEN_STATUSES as string[]);
  else if (f.status) q = q.eq("status", f.status);
  if (f.category) q = q.eq("category", f.category);
  if (f.campaign) q = q.eq("campaign_id", f.campaign);
  if (f.series) q = q.eq("series_id", f.series);
  if (f.pillar) q = q.eq("pillar_id", f.pillar);
  if (f.platform) q = q.eq("mkt_content_variants.platform", f.platform);
  if (f.q) { const p = likePattern(f.q); q = q.or(`title.ilike.${p},notes.ilike.${p}`); }
  if (f.sort === "title") q = q.order("title");
  else if (f.sort === "updated") q = q.order("updated_at", { ascending: false });
  else q = q.order("planned_at", { ascending: true, nullsFirst: false }).order("updated_at", { ascending: false });
  const { data } = await q.limit(f.limit ?? 500);
  return (data ?? []) as unknown as ContentRow[];
}

export async function content(id: string): Promise<ContentRow | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_content").select(CONTENT_COLS).eq("id", id).maybeSingle();
  return (data as unknown as ContentRow | null) ?? null;
}

export type VariantRow = {
  id: string; platform: string; custom_platform: string | null; format: string | null; caption: string | null; script: string | null;
  hashtags: string | null; cta: string | null; carousel_outline: string | null; media_notes: string | null; updated_at: string;
};

export async function variants(contentId: string): Promise<VariantRow[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_content_variants")
    .select("id, platform, custom_platform, format, caption, script, hashtags, cta, carousel_outline, media_notes, updated_at")
    .eq("content_id", contentId).order("platform").order("custom_platform");
  return (data ?? []) as VariantRow[];
}

export type Revision = { id: string; fingerprint: string; status: string; snapshot: Record<string, unknown>; created_at: string; author: string | null };

export async function revisions(contentId: string): Promise<Revision[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_content_revisions").select("id, fingerprint, status, snapshot, created_at, profiles:created_by (full_name)")
    .eq("content_id", contentId).order("created_at", { ascending: false }).limit(100);
  return ((data ?? []) as unknown as (Omit<Revision, "author"> & { profiles: { full_name: string } | null })[])
    .map(({ profiles, ...r }) => ({ ...r, author: profiles?.full_name ?? null }));
}

export type Decision = { id: string; decision: string; fingerprint: string | null; note: string | null; decided_at: string; who: string | null; subject_id: string; subject_title: string };

export async function approvals(contentId?: string, limit = 100): Promise<Decision[]> {
  const { supabase } = await loadSession();
  let q = supabase.from("mkt_approvals").select("id, decision, fingerprint, note, decided_at, subject_id, subject_title, profiles:decided_by (full_name)");
  if (contentId) q = q.eq("subject_id", contentId);
  const { data } = await q.order("decided_at", { ascending: false }).limit(limit);
  return ((data ?? []) as unknown as (Omit<Decision, "who"> & { profiles: { full_name: string } | null })[])
    .map(({ profiles, ...r }) => ({ ...r, who: profiles?.full_name ?? null }));
}

/** Counts by status for HQ (real records only). */
export async function contentCounts(): Promise<Record<string, number>> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_content").select("status").limit(10000);
  const out: Record<string, number> = {};
  for (const r of (data ?? []) as { status: string }[]) out[r.status] = (out[r.status] ?? 0) + 1;
  return out;
}

/** Productions the person can see, for the "which film" choice. */
export async function productionChoices(): Promise<{ id: string; title: string }[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("productions").select("id, title").neq("status", "archived").order("title");
  return (data ?? []) as { id: string; title: string }[];
}

export type Choices = { pillars: Named[]; series: Named[]; campaigns: Named[]; productions: { id: string; title: string }[] };

/** The pick-lists every form uses: active pillars and series, open campaigns, productions. */
export async function choices(): Promise<Choices> {
  const { supabase } = await loadSession();
  const [{ data: p }, { data: s }, { data: c }, prods] = await Promise.all([
    supabase.from("mkt_pillars").select("id, name").eq("active", true).order("sort").order("name"),
    supabase.from("mkt_series").select("id, name").eq("active", true).order("name"),
    supabase.from("mkt_campaigns").select("id, name").in("status", ["planning", "active", "paused"]).order("name"),
    productionChoices(),
  ]);
  return { pillars: (p ?? []) as Named[], series: (s ?? []) as Named[], campaigns: (c ?? []) as Named[], productions: prods };
}
