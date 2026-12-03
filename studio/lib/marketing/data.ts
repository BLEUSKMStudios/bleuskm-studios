import "server-only";

import { loadSession } from "@/lib/auth/session";
import { hubContext } from "@/lib/hub/data";
import { addDays, studioToday } from "@/lib/hub/dates";
import { MARKETING_SECTIONS } from "@/lib/sections";
import { BRAND_FIELDS, type MarketingSettings } from "./rules.ts";

// Reads for the Marketing & Publicity pages. Row Level Security decides what
// comes back; the access facts below only choose which panels to show.

export type BrandVersion = {
  id: string; version: number; is_current: boolean; created_at: string; change_note: string | null;
  author: string | null;
} & Record<(typeof BRAND_FIELDS)[number]["name"], string | null>;

export type Pillar = { id: string; name: string; description: string | null; examples: string | null; color: string; sort: number; active: boolean };

export type Access = {
  isOwner: boolean;
  /** Any grant on any of the three sections, at any level, anywhere. */
  any: boolean;
  /** Studio-level levels. */
  marketing: "none" | "view" | "edit";
  business_dev: "none" | "view" | "edit";
  publicity: "none" | "view" | "edit";
  distribution: boolean;
};

export async function marketingAccess(): Promise<Access> {
  const { me, grants } = await hubContext();
  const level = (s: string) => {
    if (me.isOwner) return "edit" as const;
    const g = grants.find((x) => x.section_key === s && x.production_id === null);
    return g ? g.level : ("none" as const);
  };
  return {
    isOwner: me.isOwner,
    any: me.isOwner || grants.some((g) => (MARKETING_SECTIONS as readonly string[]).includes(g.section_key)),
    marketing: level("marketing"),
    business_dev: level("business_dev"),
    publicity: level("publicity"),
    distribution: me.isOwner || grants.some((g) => g.section_key === "distribution"),
  };
}

const VERSION_COLUMNS = `id, version, is_current, created_at, change_note, ${BRAND_FIELDS.map((f) => f.name).join(", ")}, profiles:created_by (full_name)`;

type VersionRow = Omit<BrandVersion, "author"> & { profiles: { full_name: string } | null };
const toVersion = (r: VersionRow): BrandVersion => {
  const { profiles, ...rest } = r;
  return { ...rest, author: profiles?.full_name ?? null };
};

export async function brandVersions(): Promise<BrandVersion[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_brand_versions").select(VERSION_COLUMNS).order("version", { ascending: false }).limit(200);
  return ((data ?? []) as unknown as VersionRow[]).map(toVersion);
}

export async function currentBrand(): Promise<BrandVersion | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_brand_versions").select(VERSION_COLUMNS).eq("is_current", true).maybeSingle();
  return data ? toVersion(data as unknown as VersionRow) : null;
}

export async function pillars(): Promise<Pillar[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_pillars").select("id, name, description, examples, color, sort, active").order("sort").order("name");
  return (data ?? []) as Pillar[];
}

export type SettingsRow = MarketingSettings & { updated_at: string; author: string | null };

export async function marketingSettings(): Promise<SettingsRow | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_settings").select("*, profiles:updated_by (full_name)").maybeSingle();
  if (!data) return null;
  const { profiles, ...rest } = data as SettingsRow & { profiles: { full_name: string } | null };
  return {
    ...rest,
    ai_monthly_cap_usd: Number(rest.ai_monthly_cap_usd),
    research_max_usd_per_run: Number(rest.research_max_usd_per_run),
    research_max_usd_per_month: Number(rest.research_max_usd_per_month),
    author: profiles?.full_name ?? null,
  };
}

export type Inquiry = {
  id: string; contact_id: string | null; full_name: string | null; email: string | null; received_at: string;
  project_type: string | null; budget: string | null; timeline: string | null;
};

/** Project Inquiry form submissions from bleuskm.com (kind client_inquiry), newest first. */
export async function recentInquiries(days = 90): Promise<{ list: Inquiry[]; last30: number }> {
  const { supabase } = await loadSession();
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const { data } = await supabase.from("intake_submissions")
    .select("id, contact_id, full_name, email, received_at, payload")
    .eq("kind", "client_inquiry").neq("status", "spam").gte("received_at", since)
    .order("received_at", { ascending: false }).limit(50);
  const cut = Date.now() - 30 * 86400000;
  const rows = (data ?? []) as { id: string; contact_id: string | null; full_name: string | null; email: string | null; received_at: string; payload: Record<string, unknown> }[];
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    list: rows.slice(0, 6).map((r) => ({
      id: r.id, contact_id: r.contact_id, full_name: r.full_name, email: r.email, received_at: r.received_at,
      project_type: s(r.payload?.["Project Type"]), budget: s(r.payload?.Budget), timeline: s(r.payload?.Timeline),
    })),
    last30: rows.filter((r) => Date.parse(r.received_at) >= cut).length,
  };
}

export type FestivalDeadline = { id: string; festival: string; deadline: string; status: string; production: string | null; production_slug: string | null };

/** Festival deadlines in the next 90 days that still need doing (Distribution records). */
export async function festivalDeadlines(): Promise<FestivalDeadline[]> {
  const { supabase } = await loadSession();
  const today = studioToday();
  const { data } = await supabase.from("festival_submissions")
    .select("id, festival, deadline, status, productions:production_id (title, slug)")
    .gte("deadline", today).lte("deadline", addDays(today, 90)).in("status", ["researching", "planned"])
    .order("deadline").limit(8);
  return ((data ?? []) as unknown as { id: string; festival: string; deadline: string; status: string; productions: { title: string; slug: string } | null }[])
    .map((r) => ({ id: r.id, festival: r.festival, deadline: r.deadline, status: r.status, production: r.productions?.title ?? null, production_slug: r.productions?.slug ?? null }));
}

/** Names only, never values: whether this deployment has an AI key yet. */
export function aiConfigured(): boolean {
  return Boolean((process.env.ANTHROPIC_API_KEY ?? "").trim());
}
