// The Asset Library: vocabularies, file checks, form parsing and the honesty
// rules for provenance. Pure code (unit-tested). The database repeats every
// rule (20261210090000_marketing_assets.sql), so a tampered form can't get
// past them.

import { safeFileName } from "../hub/script-files.ts";
import { parseTags } from "./content-rules.ts";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
type Entries = Iterable<[string, FormDataEntryValue | unknown]>;
type Opt = { key: string; label: string };

function fields(entries: Entries): Map<string, string> {
  const m = new Map<string, string>();
  for (const [k, v] of entries) if (typeof v === "string" && !m.has(k)) m.set(k, v);
  return m;
}
const clean = (v: string | undefined) => (v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/\r\n/g, "\n").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const optId = (v: string | undefined) => (UUID.test(clean(v)) ? clean(v).toLowerCase() : null);
const label = (list: readonly Opt[], key: string | null | undefined) => list.find((o) => o.key === key)?.label ?? (key ?? "");
const has = (list: readonly Opt[], key: string) => list.some((o) => o.key === key);

export const ASSET_BUCKET = "marketing-assets";
/** The Supabase Free plan's per-file limit. Bigger video goes in Google Drive. */
export const MAX_ASSET_BYTES = 50 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Vocabularies (the same lists the database checks)
// ---------------------------------------------------------------------------

export const MEDIA_TYPES = [
  { key: "image", label: "Image" },
  { key: "video", label: "Video" },
  { key: "audio", label: "Audio" },
  { key: "document", label: "Document" },
  { key: "design", label: "Design (Canva or similar)" },
  { key: "other", label: "Other" },
] as const;

export const ASSET_CATEGORIES = [
  { key: "film_still", label: "Film still" },
  { key: "bts_photo", label: "BTS photo" },
  { key: "bts_footage", label: "BTS footage" },
  { key: "campaign_graphic", label: "Campaign graphic" },
  { key: "photography", label: "Photography" },
  { key: "key_art", label: "Poster / key art" },
  { key: "trailer_clip", label: "Trailer or clip" },
  { key: "video", label: "Video (other)" },
  { key: "logo_brand", label: "Logo / brand mark" },
  { key: "moodboard", label: "Moodboard" },
  { key: "document", label: "Document / deck" },
  { key: "audio", label: "Audio / music" },
  { key: "other", label: "Other" },
] as const;

/**
 * What the asset IS. Always chosen, never assumed. The tone drives the badge
 * colour; `public` says whether it may ever be presented as the studio's own
 * finished work.
 */
export const PROVENANCE = [
  { key: "portfolio", label: "Portfolio work", short: "Portfolio", tone: "good", what: "Real, completed work by BLEUSKM (a film, a client project, a published shoot)." },
  { key: "bts", label: "Behind the scenes", short: "BTS", tone: "info", what: "Real material from a real shoot or production, not the finished piece." },
  { key: "speculative", label: "Speculative concept", short: "Spec concept", tone: "warn", what: "A pitch or concept that was not commissioned. Never shown as client work." },
  { key: "ai_mockup", label: "AI-generated mockup", short: "AI mockup", tone: "warn", what: "Made or altered with AI. Always disclosed as AI; never shown as a real shoot." },
  { key: "third_party_reference", label: "Third-party reference", short: "Reference", tone: "muted", what: "Someone else's work, kept for inspiration. Internal only, never published." },
] as const;
export type Provenance = (typeof PROVENANCE)[number]["key"];

export const SERVICE_CATEGORIES = [
  { key: "original_film", label: "Original film" },
  { key: "fashion_campaign", label: "Fashion campaign / lookbook" },
  { key: "music_video", label: "Music video" },
  { key: "photography", label: "Photography" },
  { key: "branded_content", label: "Branded content" },
  { key: "commercial", label: "Commercial" },
  { key: "creative_direction", label: "Creative direction" },
  { key: "editing_post", label: "Editing / post-production" },
  { key: "experimental", label: "Experimental visual concept" },
  { key: "studio_brand", label: "Studio brand" },
  { key: "other", label: "Other" },
] as const;

export const USAGE_RIGHTS = [
  { key: "cleared", label: "Cleared for use", tone: "good", what: "Rights, releases and credits are sorted; it can appear in published work." },
  { key: "restricted", label: "Cleared with restrictions", tone: "warn", what: "Usable, within the restrictions written below." },
  { key: "pending", label: "Clearance pending", tone: "warn", what: "Not yet cleared. Attach it as a reference only." },
  { key: "internal_only", label: "Internal only", tone: "muted", what: "Never published. Planning and reference only." },
] as const;

export const RELEASES = [
  { key: "unknown", label: "Not checked" },
  { key: "not_needed", label: "Not needed" },
  { key: "pending", label: "Pending" },
  { key: "on_file", label: "On file" },
] as const;

export const SOURCE_KINDS = [
  { key: "upload", label: "Uploaded file" },
  { key: "drive", label: "Google Drive link" },
  { key: "canva", label: "Canva link" },
  { key: "link", label: "Other link" },
  { key: "production_document", label: "Production document (linked)" },
  { key: "production_deliverable", label: "Post-Production deliverable (linked)" },
] as const;

export const LINK_ROLES = [
  { key: "media", label: "Media (appears in the work)" },
  { key: "reference", label: "Reference (planning only)" },
] as const;

export const mediaTypeLabel = (k: string | null | undefined) => label(MEDIA_TYPES, k);
export const assetCategoryLabel = (k: string | null | undefined) => label(ASSET_CATEGORIES, k);
export const serviceLabel = (k: string | null | undefined) => label(SERVICE_CATEGORIES, k);
export const sourceKindLabel = (k: string | null | undefined) => label(SOURCE_KINDS, k);
export const releasesLabel = (k: string | null | undefined) => label(RELEASES, k);
export const provenanceOf = (k: string) => PROVENANCE.find((p) => p.key === k) ?? PROVENANCE[PROVENANCE.length - 1];
export const usageOf = (k: string) => USAGE_RIGHTS.find((u) => u.key === k) ?? USAGE_RIGHTS[2];

/** May this provenance name a client (a real commission)? */
export const namesClient = (p: string) => p === "portfolio" || p === "bts";

/**
 * The line shown with every asset about who it was for. A speculative or AI
 * concept is never presented as a client project.
 */
export function clientLine(provenance: string, client: string | null | undefined): string | null {
  const c = (client ?? "").trim();
  if (!c) return provenance === "speculative" ? "Speculative concept, not commissioned" : null;
  if (namesClient(provenance)) return `Client: ${c}`;
  if (provenance === "third_party_reference") return `Reference: ${c} (not BLEUSKM work)`;
  return `Concept for ${c}, not commissioned`;
}

/** The disclosure to keep with an asset wherever it's used (null when none is needed). */
export function disclosure(provenance: string): string | null {
  switch (provenance) {
    case "speculative": return "Speculative concept. Not a commissioned or completed client project.";
    case "ai_mockup": return "AI-generated mockup. Disclose AI use; don't present it as a real shoot.";
    case "third_party_reference": return "Third-party work. Reference only: never publish it or present it as BLEUSKM's.";
    default: return null;
  }
}

export type MediaCheck = { provenance: string; usage_rights: string; license_expires: string | null; status: string };

/** Why this asset can't be attached as media (null when it can). Mirrors the database. */
export function mediaBlockReason(a: MediaCheck, today: string): string | null {
  if (a.status === "archived") return "It's archived.";
  if (a.provenance === "third_party_reference") return "Third-party material is reference only.";
  if (a.usage_rights !== "cleared" && a.usage_rights !== "restricted") return "It isn't cleared for use yet.";
  if (a.license_expires && a.license_expires < today) return "Its license has expired.";
  return null;
}

/** Content whose attachments are locked (its approval covers what's attached). */
export const CONTENT_LOCKED = ["in_review", "approved", "ready_to_publish", "published", "archived"] as const;
export const contentLocked = (status: string) => (CONTENT_LOCKED as readonly string[]).includes(status);

export function licenseState(expires: string | null, today: string): "none" | "expired" | "soon" | "ok" {
  if (!expires) return "none";
  if (expires < today) return "expired";
  const days = (Date.parse(`${expires}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;
  return days <= 30 ? "soon" : "ok";
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

const FILE_TYPES: Record<string, { mime: string; media: "image" | "video" | "audio" | "document" }> = {
  jpg: { mime: "image/jpeg", media: "image" },
  jpeg: { mime: "image/jpeg", media: "image" },
  png: { mime: "image/png", media: "image" },
  webp: { mime: "image/webp", media: "image" },
  gif: { mime: "image/gif", media: "image" },
  avif: { mime: "image/avif", media: "image" },
  mp4: { mime: "video/mp4", media: "video" },
  mov: { mime: "video/quicktime", media: "video" },
  webm: { mime: "video/webm", media: "video" },
  m4v: { mime: "video/x-m4v", media: "video" },
  mp3: { mime: "audio/mpeg", media: "audio" },
  wav: { mime: "audio/wav", media: "audio" },
  m4a: { mime: "audio/mp4", media: "audio" },
  pdf: { mime: "application/pdf", media: "document" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", media: "document" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", media: "document" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", media: "document" },
  txt: { mime: "text/plain", media: "document" },
};
export const ASSET_ACCEPT = Object.keys(FILE_TYPES).map((e) => `.${e}`).join(",");
export const ASSET_TYPES_TEXT = "JPG, PNG, WEBP, GIF, AVIF, MP4, MOV, WEBM, M4V, MP3, WAV, M4A, PDF, DOCX, PPTX, XLSX or TXT";

export function assetFileType(fileName: string): { ext: string; mime: string; media: "image" | "video" | "audio" | "document" } | null {
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (!ext || !FILE_TYPES[ext]) return null;
  return { ext, ...FILE_TYPES[ext] };
}

/** Why this file can't be uploaded (null when it can). */
export function fileProblem(fileName: string, size: number): string | null {
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (!assetFileType(fileName)) {
    if (ext === "heic" || ext === "heif") return "HEIC photos can't be previewed in most browsers. Export it as JPG (iPhones do this when sharing), then upload.";
    return `That file type can't be uploaded. Use ${ASSET_TYPES_TEXT}, or add a Google Drive link.`;
  }
  if (!Number.isFinite(size) || size <= 0) return "That file is empty.";
  if (size > MAX_ASSET_BYTES) return "That file is over 50 MB (the current storage plan's limit). Put it in Google Drive and add the Drive link instead.";
  return null;
}

/** <asset id>/<time>-<name>: the only place an asset's file may live (the database checks too). */
export function assetStoragePath(assetId: string, fileName: string, now: number = Date.now()): string {
  return `${assetId}/${now}-${safeFileName(fileName)}`;
}

export function isAssetPath(assetId: string, path: string): boolean {
  const prefix = `${assetId}/`;
  return UUID.test(assetId) && path.startsWith(prefix) && /^[0-9]{10,16}-[A-Za-z0-9._-]{1,200}$/.test(path.slice(prefix.length));
}

/** A title from a file name: no extension, separators as spaces. */
export function titleFromFile(fileName: string): string {
  const t = fileName.replace(/\.[A-Za-z0-9]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return (t || "Untitled").slice(0, 200);
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

export type LinkKind = "drive" | "canva" | "link";

/** An https link and what kind it is, or null. Mirrors private.mkt_link_kind. */
export function parseAssetLink(raw: string): { url: string; kind: LinkKind } | null {
  const v = clean(raw);
  if (!/^https:\/\/[^\s]+$/i.test(v) || v.length > 1000) return null;
  let u: URL;
  try { u = new URL(v); } catch { return null; }
  if (u.protocol !== "https:" || !u.hostname.includes(".")) return null;
  const host = u.hostname.toLowerCase();
  // Keep the address as typed (the database checks the same text).
  const kind: LinkKind = /^https:\/\/(drive|docs)\.google\.com\//i.test(v) ? "drive"
    : /^https:\/\/((www\.)?canva\.com|canva\.link)\//i.test(v) ? "canva" : "link";
  if (kind === "link" && (host === "localhost" || /^[0-9.]+$/.test(host))) return null;
  return { url: v, kind };
}

// ---------------------------------------------------------------------------
// The details form
// ---------------------------------------------------------------------------

export type AssetDraft = {
  title: string; description: string | null; media_type: string; category: string; provenance: string;
  service_category: string | null; client_name: string | null; client_contact_id: string | null;
  production_id: string | null; campaign_id: string | null; series_id: string | null;
  moods: string[]; tags: string[]; creator: string | null; rights_holder: string | null; usage_rights: string;
  license_terms: string | null; restrictions: string | null; license_expires: string | null; releases: string;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** The details shared by every asset. `titleOverride` names one file of a batch upload. */
export function parseAssetDetails(entries: Entries, titleOverride?: string): Parsed<AssetDraft> {
  const m = fields(entries);
  const title = clean(titleOverride ?? m.get("title")).replace(/\s+/g, " ");
  if (!title || title.length > 200) return { ok: false, error: "Give the asset a title (up to 200 characters)." };
  const provenance = clean(m.get("provenance"));
  if (!has(PROVENANCE, provenance)) return { ok: false, error: "Choose what this asset is: portfolio, BTS, speculative concept, AI mockup or third-party reference." };
  const media = clean(m.get("media_type"));
  if (!has(MEDIA_TYPES, media)) return { ok: false, error: "Choose the media type." };
  const category = clean(m.get("category")) || "other";
  if (!has(ASSET_CATEGORIES, category)) return { ok: false, error: "Choose a category." };
  const service = clean(m.get("service_category")) || null;
  if (service && !has(SERVICE_CATEGORIES, service)) return { ok: false, error: "Choose a service category." };
  let usage = clean(m.get("usage_rights")) || "pending";
  if (!has(USAGE_RIGHTS, usage)) return { ok: false, error: "Choose the usage rights." };
  if (provenance === "third_party_reference") usage = "internal_only";
  const releases = clean(m.get("releases")) || "unknown";
  if (!has(RELEASES, releases)) return { ok: false, error: "Choose the releases status." };
  const expires = clean(m.get("license_expires")) || null;
  if (expires && !validDate(expires)) return { ok: false, error: "Enter the license expiry as a date." };
  const client = clean(m.get("client_name")).replace(/\s+/g, " ");
  if (client.length > 200) return { ok: false, error: "Keep the client or brand name under 200 characters." };
  const clientContact = namesClient(provenance) ? optId(m.get("client_contact_id")) : null;
  const description = clean(m.get("description"));
  const creator = clean(m.get("creator"));
  const holder = clean(m.get("rights_holder"));
  const terms = clean(m.get("license_terms"));
  const restrictions = clean(m.get("restrictions"));
  if (description.length > 5000) return { ok: false, error: "The description is too long (up to 5,000 characters)." };
  if (creator.length > 300 || holder.length > 300) return { ok: false, error: "Keep the creator and rights holder under 300 characters each." };
  if (terms.length > 5000 || restrictions.length > 5000) return { ok: false, error: "The license terms or restrictions are too long (up to 5,000 characters each)." };
  if (usage === "restricted" && !restrictions) return { ok: false, error: "Write the restrictions for an asset cleared with restrictions." };
  return {
    ok: true,
    value: {
      title, provenance, media_type: media, category, service_category: service, usage_rights: usage, releases,
      license_expires: expires, client_name: client || null, client_contact_id: clientContact,
      description: description || null, creator: creator || null, rights_holder: holder || null,
      license_terms: terms || null, restrictions: restrictions || null,
      production_id: optId(m.get("production_id")), campaign_id: optId(m.get("campaign_id")), series_id: optId(m.get("series_id")),
      moods: parseTags(m.get("moods") ?? ""), tags: parseTags(m.get("tags") ?? "").slice(0, 30),
    },
  };
}

// ---------------------------------------------------------------------------
// Library filters (from the address bar)
// ---------------------------------------------------------------------------

export type AssetFilters = {
  q: string; media: string; category: string; provenance: string; usage: string; source: string; service: string;
  production: string; campaign: string; series: string; client: string; mood: string;
  status: "active" | "archived" | "all"; sort: "newest" | "oldest" | "title"; page: number;
};

export function parseAssetFilters(sp: Record<string, string | string[] | undefined>): AssetFilters {
  const one = (k: string) => { const v = sp[k]; return clean(Array.isArray(v) ? v[0] : v); };
  const st = one("status");
  const sort = one("sort");
  const page = Number.parseInt(one("page"), 10);
  return {
    q: one("q").slice(0, 100),
    media: has(MEDIA_TYPES, one("media")) ? one("media") : "",
    category: has(ASSET_CATEGORIES, one("category")) ? one("category") : "",
    provenance: has(PROVENANCE, one("provenance")) ? one("provenance") : "",
    usage: has(USAGE_RIGHTS, one("usage")) ? one("usage") : "",
    source: has(SOURCE_KINDS, one("source")) ? one("source") : "",
    service: has(SERVICE_CATEGORIES, one("service")) ? one("service") : "",
    production: optId(one("production")) ?? "",
    campaign: optId(one("campaign")) ?? "",
    series: optId(one("series")) ?? "",
    client: one("client").slice(0, 200),
    mood: one("mood").toLowerCase().slice(0, 40),
    status: st === "archived" || st === "all" ? st : "active",
    sort: sort === "oldest" || sort === "title" ? sort : "newest",
    page: Number.isFinite(page) && page > 1 && page < 10000 ? page : 1,
  };
}

/** Whether any filter beyond the defaults is set (for the "no matches" empty state). */
export function filtered(f: AssetFilters): boolean {
  return Boolean(f.q || f.media || f.category || f.provenance || f.usage || f.source || f.service || f.production
    || f.campaign || f.series || f.client || f.mood || f.status !== "active");
}

/** The address of a library page with these filters (empty ones left out). */
export function filterHref(f: Partial<AssetFilters>, patch: Partial<AssetFilters> = {}): string {
  const all = { ...f, ...patch } as Record<string, string | number | undefined>;
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(all)) {
    if (v === undefined || v === "" || (k === "status" && v === "active") || (k === "sort" && v === "newest") || (k === "page" && Number(v) <= 1)) continue;
    p.set(k, String(v));
  }
  const s = p.toString();
  return `/marketing/assets${s ? `?${s}` : ""}`;
}

/** A tag or mood that can be matched as an exact array element in a PostgREST filter. */
export const plainWord = (q: string) => /^[a-z0-9][a-z0-9 &'-]{0,39}$/i.test(q);
