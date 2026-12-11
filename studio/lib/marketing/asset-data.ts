import "server-only";

import { loadSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { DOC_BUCKET } from "@/lib/hub/doc-files";
import { likePattern } from "./content-rules.ts";
import { ASSET_BUCKET, plainWord, type AssetFilters } from "./asset-rules.ts";

// Reads for the Asset Library. Row Level Security lets only the director
// (owner) see any of it. File previews are short-lived signed links made
// here on the server after the record was read with the person's own session.

export const PAGE_SIZE = 48;
const PREVIEW_SECONDS = 60 * 60;

export type Version = {
  id: string; version: number; storage_path: string | null; external_url: string | null; file_name: string | null;
  mime_type: string | null; size_bytes: number | null; note: string | null; created_at: string; author: string | null;
};

export type AssetRow = {
  id: string; title: string; description: string | null; media_type: string; category: string; provenance: string;
  service_category: string | null; client_name: string | null; client_contact_id: string | null;
  production_id: string | null; campaign_id: string | null; series_id: string | null; moods: string[]; tags: string[];
  creator: string | null; rights_holder: string | null; usage_rights: string; license_terms: string | null;
  restrictions: string | null; license_expires: string | null; releases: string; source_kind: string;
  linked_document_id: string | null; linked_deliverable_id: string | null; current_version_id: string | null;
  status: string; archived_at: string | null; created_at: string; updated_at: string;
  production: { title: string; slug: string } | null;
  campaign: { name: string } | null;
  series: { name: string } | null;
  client_contact: { full_name: string } | null;
  current: Omit<Version, "author"> | null;
  document: { id: string; title: string; drive_url: string | null; storage_path: string | null; file_name: string | null; mime_type: string | null; production_id: string | null } | null;
  deliverable: { id: string; name: string; file_url: string | null; production_id: string } | null;
  /** Filled in by withPreviews(): a signed link to view the file, or the external link. */
  view_url?: string | null;
  /** True when view_url is a private, signed, short-lived link to a stored file. */
  view_signed?: boolean;
};

const VERSION_COLS = "id, version, storage_path, external_url, file_name, mime_type, size_bytes, note, created_at";
const ASSET_COLS = `id, title, description, media_type, category, provenance, service_category, client_name, client_contact_id,
  production_id, campaign_id, series_id, moods, tags, creator, rights_holder, usage_rights, license_terms, restrictions,
  license_expires, releases, source_kind, linked_document_id, linked_deliverable_id, current_version_id, status, archived_at,
  created_at, updated_at,
  production:production_id (title, slug), campaign:campaign_id (name), series:series_id (name),
  client_contact:client_contact_id (full_name),
  current:current_version_id (${VERSION_COLS}),
  document:linked_document_id (id, title, drive_url, storage_path, file_name, mime_type, production_id),
  deliverable:linked_deliverable_id (id, name, file_url, production_id)`.replace(/\s+/g, " ");

/** Adds view links: signed (one hour) for stored files, the original address for links. */
export async function withPreviews<T extends AssetRow>(rows: T[]): Promise<T[]> {
  const admin = createAdminClient();
  const own = rows.filter((r) => r.current?.storage_path).map((r) => r.current!.storage_path!);
  const docs = rows.filter((r) => r.document?.storage_path).map((r) => r.document!.storage_path!);
  const signed = new Map<string, string>();
  if (admin && own.length) {
    const { data } = await admin.storage.from(ASSET_BUCKET).createSignedUrls(own, PREVIEW_SECONDS);
    for (const d of data ?? []) if (d.path && d.signedUrl) signed.set(`a:${d.path}`, d.signedUrl);
  }
  if (admin && docs.length) {
    // The document rows were read with the person's own session (Row Level
    // Security), so only documents they can see reach this point.
    const { data } = await admin.storage.from(DOC_BUCKET).createSignedUrls(docs, PREVIEW_SECONDS);
    for (const d of data ?? []) if (d.path && d.signedUrl) signed.set(`d:${d.path}`, d.signedUrl);
  }
  return rows.map((r) => {
    if (r.current?.storage_path) return { ...r, view_url: signed.get(`a:${r.current.storage_path}`) ?? null, view_signed: true };
    if (r.current?.external_url) return { ...r, view_url: r.current.external_url, view_signed: false };
    if (r.document?.storage_path) return { ...r, view_url: signed.get(`d:${r.document.storage_path}`) ?? null, view_signed: true };
    if (r.document?.drive_url) return { ...r, view_url: r.document.drive_url, view_signed: false };
    if (r.deliverable?.file_url) return { ...r, view_url: r.deliverable.file_url, view_signed: false };
    return { ...r, view_url: null, view_signed: false };
  });
}

/** The mime type to preview with (a linked document's own type, or the current file's). */
export function previewMime(a: AssetRow): string | null {
  return a.current?.storage_path ? a.current.mime_type : a.document?.storage_path ? a.document.mime_type : null;
}

export async function assets(f: AssetFilters): Promise<{ rows: AssetRow[]; total: number }> {
  const { supabase } = await loadSession();
  let q = supabase.from("mkt_assets").select(ASSET_COLS, { count: "exact" });
  if (f.status !== "all") q = q.eq("status", f.status);
  if (f.media) q = q.eq("media_type", f.media);
  if (f.category) q = q.eq("category", f.category);
  if (f.provenance) q = q.eq("provenance", f.provenance);
  if (f.usage) q = q.eq("usage_rights", f.usage);
  if (f.source) q = q.eq("source_kind", f.source);
  if (f.service) q = q.eq("service_category", f.service);
  if (f.production) q = q.eq("production_id", f.production);
  if (f.campaign) q = q.eq("campaign_id", f.campaign);
  if (f.series) q = q.eq("series_id", f.series);
  if (f.client) q = q.ilike("client_name", likePattern(f.client));
  if (f.mood && plainWord(f.mood)) q = q.contains("moods", [f.mood]);
  if (f.q) {
    const p = likePattern(f.q);
    const parts = [`title.ilike.${p}`, `description.ilike.${p}`, `client_name.ilike.${p}`, `creator.ilike.${p}`, `rights_holder.ilike.${p}`];
    if (plainWord(f.q)) {
      const w = JSON.stringify(f.q.toLowerCase());
      parts.push(`tags.cs.{${w}}`, `moods.cs.{${w}}`);
    }
    q = q.or(parts.join(","));
  }
  q = f.sort === "title" ? q.order("title") : q.order("created_at", { ascending: f.sort === "oldest" });
  const from = (f.page - 1) * PAGE_SIZE;
  const { data, count } = await q.range(from, from + PAGE_SIZE - 1);
  return { rows: await withPreviews((data ?? []) as unknown as AssetRow[]), total: count ?? 0 };
}

export async function asset(id: string): Promise<AssetRow | null> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_assets").select(ASSET_COLS).eq("id", id).maybeSingle();
  if (!data) return null;
  return (await withPreviews([data as unknown as AssetRow]))[0];
}

export async function assetCount(): Promise<number> {
  const { supabase } = await loadSession();
  const { count } = await supabase.from("mkt_assets").select("id", { count: "exact", head: true });
  return count ?? 0;
}

export async function versions(assetId: string): Promise<(Version & { view_url: string | null })[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_asset_versions").select(`${VERSION_COLS}, profiles:created_by (full_name)`)
    .eq("asset_id", assetId).order("version", { ascending: false });
  const rows = ((data ?? []) as unknown as (Omit<Version, "author"> & { profiles: { full_name: string } | null })[])
    .map(({ profiles, ...v }) => ({ ...v, author: profiles?.full_name ?? null }));
  const admin = createAdminClient();
  const paths = rows.filter((v) => v.storage_path).map((v) => v.storage_path!);
  const signed = new Map<string, string>();
  if (admin && paths.length) {
    const { data: s } = await admin.storage.from(ASSET_BUCKET).createSignedUrls(paths, PREVIEW_SECONDS);
    for (const d of s ?? []) if (d.path && d.signedUrl) signed.set(d.path, d.signedUrl);
  }
  return rows.map((v) => ({ ...v, view_url: v.storage_path ? signed.get(v.storage_path) ?? null : v.external_url }));
}

export type Credit = { id: string; name: string; role: string; contact_id: string | null; sort: number; contact: { full_name: string } | null };

export async function credits(assetId: string): Promise<Credit[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_asset_credits").select("id, name, role, contact_id, sort, contact:contact_id (full_name)")
    .eq("asset_id", assetId).order("sort").order("created_at");
  return (data ?? []) as unknown as Credit[];
}

export type Usage = {
  id: string; role: string; note: string | null; created_at: string;
  content: { id: string; title: string; status: string } | null;
  campaign: { id: string; name: string; status: string } | null;
  idea: { id: string; title: string; status: string } | null;
};

/** Where one asset is attached. */
export async function usages(assetId: string): Promise<Usage[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_asset_links")
    .select("id, role, note, created_at, content:content_id (id, title, status), campaign:campaign_id (id, name, status), idea:idea_id (id, title, status)")
    .eq("asset_id", assetId).order("created_at");
  return (data ?? []) as unknown as Usage[];
}

export type Target = "content" | "campaign" | "idea";
export type Attached = { id: string; role: string; note: string | null; asset: AssetRow };

/** The assets attached to one content item, campaign or idea. */
export async function attachments(target: Target, id: string): Promise<Attached[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_asset_links")
    .select(`id, role, note, asset:asset_id (${ASSET_COLS})`)
    .eq(`${target}_id`, id).order("created_at");
  const rows = (data ?? []) as unknown as { id: string; role: string; note: string | null; asset: AssetRow }[];
  const withViews = await withPreviews(rows.map((r) => r.asset));
  return rows.map((r, i) => ({ ...r, asset: withViews[i] }));
}

export type Pickable = { id: string; title: string; provenance: string; usage_rights: string; license_expires: string | null; status: string; media_type: string };

/** Active assets to choose from when attaching. */
export async function pickableAssets(): Promise<Pickable[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_assets").select("id, title, provenance, usage_rights, license_expires, status, media_type")
    .eq("status", "active").order("title").limit(1000);
  return (data ?? []) as Pickable[];
}

/** Content, campaigns and ideas an asset can be attached to. */
export async function attachTargets(): Promise<{ content: { id: string; name: string; status: string }[]; campaigns: { id: string; name: string }[]; ideas: { id: string; name: string }[] }> {
  const { supabase } = await loadSession();
  const [{ data: c }, { data: k }, { data: i }] = await Promise.all([
    supabase.from("mkt_content").select("id, title, status").in("status", ["idea", "draft", "needs_revision", "rejected"]).order("updated_at", { ascending: false }).limit(500),
    supabase.from("mkt_campaigns").select("id, name").in("status", ["planning", "active", "paused"]).order("name"),
    supabase.from("mkt_ideas").select("id, title").neq("status", "archived").order("created_at", { ascending: false }).limit(500),
  ]);
  return {
    content: ((c ?? []) as { id: string; title: string; status: string }[]).map((x) => ({ id: x.id, name: x.title, status: x.status })),
    campaigns: (k ?? []) as { id: string; name: string }[],
    ideas: ((i ?? []) as { id: string; title: string }[]).map((x) => ({ id: x.id, name: x.title })),
  };
}

export type ProductionFile = { kind: "document" | "deliverable"; id: string; title: string; production: string | null; production_id: string | null; detail: string; linked_asset: string | null };

/**
 * Production records with a file or link that can be linked into the library
 * (Documents and Post-Production deliverables), with the asset already
 * linking each one, so nothing is linked twice.
 */
export async function productionFiles(): Promise<ProductionFile[]> {
  const { supabase } = await loadSession();
  const [{ data: docs }, { data: dels }, { data: linked }] = await Promise.all([
    supabase.from("documents").select("id, title, category, drive_url, storage_path, file_name, production_id, productions:production_id (title)")
      .or("drive_url.not.is.null,storage_path.not.is.null").neq("category", "contract").order("updated_at", { ascending: false }).limit(500),
    supabase.from("deliverables").select("id, name, kind, file_url, production_id, productions:production_id (title)")
      .not("file_url", "is", null).order("updated_at", { ascending: false }).limit(500),
    supabase.from("mkt_assets").select("id, linked_document_id, linked_deliverable_id").or("linked_document_id.not.is.null,linked_deliverable_id.not.is.null"),
  ]);
  const byDoc = new Map<string, string>();
  const byDel = new Map<string, string>();
  for (const l of (linked ?? []) as { id: string; linked_document_id: string | null; linked_deliverable_id: string | null }[]) {
    if (l.linked_document_id) byDoc.set(l.linked_document_id, l.id);
    if (l.linked_deliverable_id) byDel.set(l.linked_deliverable_id, l.id);
  }
  type D = { id: string; title: string; category: string; drive_url: string | null; storage_path: string | null; file_name: string | null; production_id: string | null; productions: { title: string } | null };
  type L = { id: string; name: string; kind: string; file_url: string; production_id: string; productions: { title: string } | null };
  return [
    ...((docs ?? []) as unknown as D[]).map((d): ProductionFile => ({
      kind: "document", id: d.id, title: d.title, production: d.productions?.title ?? null, production_id: d.production_id,
      detail: d.storage_path ? `Stored file${d.file_name ? `: ${d.file_name}` : ""}` : "Google Drive or other link", linked_asset: byDoc.get(d.id) ?? null,
    })),
    ...((dels ?? []) as unknown as L[]).map((d): ProductionFile => ({
      kind: "deliverable", id: d.id, title: d.name, production: d.productions?.title ?? null, production_id: d.production_id,
      detail: `Deliverable (${d.kind.replace(/_/g, " ")})`, linked_asset: byDel.get(d.id) ?? null,
    })),
  ];
}

/** Why the production-file list may be empty: what exists, and what doesn't qualify. */
export async function productionFileStats(): Promise<{ documents: number; contracts: number; withoutFile: number; deliverables: number; deliverablesWithoutLink: number }> {
  const { supabase } = await loadSession();
  const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
  const [documents, contracts, withoutFile, deliverables, deliverablesWithoutLink] = await Promise.all([
    count(supabase.from("documents").select("id", { count: "exact", head: true })),
    count(supabase.from("documents").select("id", { count: "exact", head: true }).eq("category", "contract")),
    count(supabase.from("documents").select("id", { count: "exact", head: true }).neq("category", "contract").is("drive_url", null).is("storage_path", null)),
    count(supabase.from("deliverables").select("id", { count: "exact", head: true })),
    count(supabase.from("deliverables").select("id", { count: "exact", head: true }).is("file_url", null)),
  ]);
  return { documents, contracts, withoutFile, deliverables, deliverablesWithoutLink };
}

/** Distinct moods and client names in use, for the filter pick-lists. */
export async function facetValues(): Promise<{ moods: string[]; clients: string[] }> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("mkt_assets").select("moods, client_name").limit(5000);
  const moods = new Set<string>();
  const clients = new Set<string>();
  for (const r of (data ?? []) as { moods: string[]; client_name: string | null }[]) {
    for (const m of r.moods ?? []) moods.add(m);
    if (r.client_name) clients.add(r.client_name);
  }
  return { moods: [...moods].sort(), clients: [...clients].sort((a, b) => a.localeCompare(b)) };
}

/** Client contacts, for naming a real client on portfolio and BTS work. */
export async function clientContacts(): Promise<{ id: string; name: string }[]> {
  const { supabase } = await loadSession();
  const { data } = await supabase.from("contacts").select("id, full_name, company").eq("category", "client").order("full_name").limit(1000);
  return ((data ?? []) as { id: string; full_name: string; company: string | null }[]).map((c) => ({ id: c.id, name: c.company ? `${c.full_name} (${c.company})` : c.full_name }));
}
