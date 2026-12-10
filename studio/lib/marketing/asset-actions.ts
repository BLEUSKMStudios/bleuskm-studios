"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { loadSession, requireSignedIn } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/sections";
import { writeBlockReason } from "@/lib/hub/env";
import {
  ASSET_BUCKET, LINK_ROLES, assetFileType, assetStoragePath, fileProblem, isAssetPath, parseAssetDetails, parseAssetLink,
} from "./asset-rules.ts";

// The Asset Library's saves. Director only for now: every action checks the
// signed-in person is the owner, this deployment may save, and then Row
// Level Security (owner only) and the table triggers check again. Files go
// straight from the browser to the private bucket through a one-time upload
// address; they never pass through the hub's server.

export type ActionState = { error?: string; done?: string } | undefined;
export type UploadTicket = { error?: string; assetId?: string; path?: string; signedUrl?: string; contentType?: string };

const DIRECTOR_ONLY = "The Asset Library is director-only for now.";
const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

async function guard(): Promise<string | null> {
  const me = await requireSignedIn();
  const blocked = writeBlockReason();
  if (blocked) return blocked;
  if (!me.isOwner) return DIRECTOR_ONLY;
  return null;
}

function dbError(error: { code?: string; message?: string } | null, fallback: string): string {
  if (!error) return fallback;
  if (error.code === "23505") return "That's already in the library.";
  if ((error.code === "23514" || error.code === "42501") && error.message && !/violates|policy|permission denied/i.test(error.message)) return error.message;
  if (error.code === "42501") return "You don't have access to do that.";
  return fallback;
}

const refresh = () => revalidatePath("/marketing", "layout");

/** Confirms the browser's upload landed where the ticket said. */
async function uploaded(path: string): Promise<boolean> {
  const admin = createAdminClient();
  if (!admin) return false;
  const [folder, name] = path.split("/");
  const { data } = await admin.storage.from(ASSET_BUCKET).list(folder, { search: name, limit: 5 });
  return (data ?? []).some((o) => o.name === name);
}

// ---------------------------------------------------------------------------
// Uploads (new assets, and new versions of an asset)
// ---------------------------------------------------------------------------

/**
 * Step 1: checks the file and access, then a one-time upload address. For a
 * new asset the id is chosen now (the record is created in step 2, once the
 * file has arrived). For a new version, pass the asset's id.
 */
export async function prepareAssetUpload(fileName: string, size: number, existingAssetId?: string): Promise<UploadTicket> {
  const g = await guard();
  if (g) return { error: g };
  const problem = fileProblem(fileName, size);
  if (problem) return { error: problem };
  let assetId: string = randomUUID();
  if (existingAssetId) {
    if (!isUuid(existingAssetId)) return { error: "Unknown asset." };
    const { supabase } = await loadSession();
    const { data } = await supabase.from("mkt_assets").select("id, source_kind, status").eq("id", existingAssetId).maybeSingle();
    if (!data) return { error: "Unknown asset." };
    if (data.status === "archived") return { error: "Restore the asset before adding a version." };
    if (String(data.source_kind).startsWith("production_")) return { error: "A linked production file keeps its versions in its own record." };
    assetId = existingAssetId;
  }
  const admin = createAdminClient();
  if (!admin) return { error: "File storage isn't set up (server key missing)." };
  const path = assetStoragePath(assetId, fileName);
  const { data, error } = await admin.storage.from(ASSET_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: "The upload couldn't be started. Try again." };
  return { assetId, path: data.path, signedUrl: data.signedUrl, contentType: assetFileType(fileName)!.mime };
}

/** Step 2 for a new asset: the record, its details and version 1. */
export async function finishAssetUpload(assetId: string, path: string, fileName: string, size: number, details: [string, string][], title: string): Promise<ActionState & { id?: string }> {
  const g = await guard();
  if (g) return { error: g };
  const type = assetFileType(fileName);
  if (!type || fileProblem(fileName, size) || !isAssetPath(assetId, path)) return { error: "That file can't be added." };
  const parsed = parseAssetDetails(details, title);
  if (!parsed.ok) return { error: parsed.error };
  if (!(await uploaded(path))) return { error: "The upload didn't finish. Try again." };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_assets").insert({ ...parsed.value, id: assetId, source_kind: "upload" });
  if (error) return { error: dbError(error, "The file was uploaded but couldn't be recorded. Try again.") };
  const { error: e2 } = await supabase.from("mkt_asset_versions").insert({
    asset_id: assetId, storage_path: path, file_name: fileName.slice(0, 255), mime_type: type.mime, size_bytes: Math.round(size),
  });
  if (e2) {
    await supabase.from("mkt_assets").update({ status: "archived" }).eq("id", assetId);
    await supabase.from("mkt_assets").delete().eq("id", assetId);
    return { error: "The file was uploaded but couldn't be recorded. Try again." };
  }
  refresh();
  return { done: "Added.", id: assetId };
}

/** Step 2 for a new version of an existing asset. */
export async function finishVersionUpload(assetId: string, path: string, fileName: string, size: number, note: string): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const type = assetFileType(fileName);
  if (!type || fileProblem(fileName, size) || !isAssetPath(assetId, path)) return { error: "That file can't be added." };
  if (!(await uploaded(path))) return { error: "The upload didn't finish. Try again." };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_asset_versions").insert({
    asset_id: assetId, storage_path: path, file_name: fileName.slice(0, 255), mime_type: type.mime, size_bytes: Math.round(size),
    note: note.trim().slice(0, 500) || null,
  });
  if (error) return { error: dbError(error, "The file was uploaded but couldn't be recorded. Try again.") };
  refresh();
  return { done: "New version added. It's now the current file; earlier versions are kept below." };
}

// ---------------------------------------------------------------------------
// Links (Google Drive, Canva, other) and production records
// ---------------------------------------------------------------------------

export async function addLinkedAsset(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const link = parseAssetLink(text(form.get("url")));
  if (!link) return { error: "Paste a full https:// link (Google Drive, Canva or another site)." };
  const parsed = parseAssetDetails(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const id = randomUUID();
  const { error } = await supabase.from("mkt_assets").insert({ ...parsed.value, id, source_kind: link.kind });
  if (error) return { error: dbError(error, "The link couldn't be added.") };
  const { error: e2 } = await supabase.from("mkt_asset_versions").insert({ asset_id: id, external_url: link.url });
  if (e2) {
    await supabase.from("mkt_assets").update({ status: "archived" }).eq("id", id);
    await supabase.from("mkt_assets").delete().eq("id", id);
    return { error: dbError(e2, "The link couldn't be added.") };
  }
  refresh();
  redirect(`/marketing/assets/${id}?added=link`);
}

export async function addLinkVersion(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("asset_id"));
  if (!isUuid(id)) return { error: "Unknown asset." };
  const link = parseAssetLink(text(form.get("url")));
  if (!link) return { error: "Paste a full https:// link." };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_asset_versions").insert({ asset_id: id, external_url: link.url, note: text(form.get("note")).slice(0, 500) || null });
  if (error) return { error: dbError(error, "The new version couldn't be added.") };
  refresh();
  return { done: "New version added. It's now the current one; earlier versions are kept." };
}

/** Links a production Document or deliverable into the library. Nothing is copied. */
export async function linkProductionFile(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const [kind, recordId] = text(form.get("record")).split(":");
  if (!(kind === "document" || kind === "deliverable") || !isUuid(recordId ?? "")) return { error: "Choose the production file to link." };
  const { supabase } = await loadSession();
  const table = kind === "document" ? "documents" : "deliverables";
  const { data: rec } = await supabase.from(table).select(kind === "document" ? "id, title, production_id" : "id, name, production_id").eq("id", recordId).maybeSingle();
  if (!rec) return { error: "That production file wasn't found." };
  const r = rec as unknown as { title?: string; name?: string; production_id: string | null };
  const entries = [...form.entries()].filter(([k]) => k !== "production_id" && !(k === "title" && !text(form.get("title"))));
  const parsed = parseAssetDetails([...entries, ["production_id", r.production_id ?? ""]], text(form.get("title")) || r.title || r.name || "Production file");
  if (!parsed.ok) return { error: parsed.error };
  const id = randomUUID();
  const { error } = await supabase.from("mkt_assets").insert({
    ...parsed.value, id,
    source_kind: kind === "document" ? "production_document" : "production_deliverable",
    [kind === "document" ? "linked_document_id" : "linked_deliverable_id"]: recordId,
  });
  if (error) return { error: error.code === "23505" ? "That production file is already in the library." : dbError(error, "It couldn't be linked.") };
  refresh();
  redirect(`/marketing/assets/${id}?added=production`);
}

// ---------------------------------------------------------------------------
// Details, status, versions and credits
// ---------------------------------------------------------------------------

export async function saveAsset(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown asset." };
  const parsed = parseAssetDetails(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_assets").update(parsed.value).eq("id", id).select("id");
  if (error || !data?.length) return { error: dbError(error, "The changes couldn't be saved.") };
  refresh();
  return { done: "Saved." };
}

export async function setAssetStatus(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  const status = text(form.get("status"));
  if (!isUuid(id) || (status !== "active" && status !== "archived")) return { error: "Unknown asset." };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_assets").update({ status }).eq("id", id).select("title");
  if (error || !data?.length) return { error: dbError(error, "The change couldn't be saved.") };
  refresh();
  return { done: status === "archived" ? "Archived. It's hidden from the library and can't be newly attached; where it's already used, it stays." : "Restored to the library." };
}

/** Deletes an archived asset that's attached nowhere, with its stored files. */
export async function deleteAsset(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown asset." };
  const { supabase } = await loadSession();
  const { data: vs } = await supabase.from("mkt_asset_versions").select("storage_path").eq("asset_id", id);
  const { data, error } = await supabase.from("mkt_assets").delete().eq("id", id).select("id");
  if (error || !data?.length) return { error: dbError(error, "It couldn't be deleted.") };
  const paths = ((vs ?? []) as { storage_path: string | null }[]).map((v) => v.storage_path).filter((p): p is string => !!p && isAssetPath(id, p));
  const admin = createAdminClient();
  if (admin && paths.length) await admin.storage.from(ASSET_BUCKET).remove(paths);
  refresh();
  redirect("/marketing/assets?deleted=1");
}

export async function makeVersionCurrent(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("asset_id"));
  const versionId = text(form.get("version_id"));
  if (!isUuid(id) || !isUuid(versionId)) return { error: "Unknown version." };
  const { supabase } = await loadSession();
  const { data: v } = await supabase.from("mkt_asset_versions").select("storage_path, external_url").eq("id", versionId).eq("asset_id", id).maybeSingle();
  if (!v) return { error: "Unknown version." };
  const kind = v.storage_path ? "upload" : parseAssetLink(String(v.external_url))?.kind ?? "link";
  const { data, error } = await supabase.from("mkt_assets").update({ current_version_id: versionId, source_kind: kind }).eq("id", id).select("id");
  if (error || !data?.length) return { error: dbError(error, "Couldn't change the current version.") };
  refresh();
  return { done: "That version is now the current one." };
}

export async function addCredit(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const asset_id = text(form.get("asset_id"));
  const name = text(form.get("name")).replace(/\s+/g, " ");
  const role = text(form.get("role")).replace(/\s+/g, " ");
  const contact = text(form.get("contact_id"));
  if (!isUuid(asset_id)) return { error: "Unknown asset." };
  if (!name || name.length > 200) return { error: "Enter the person's or company's name (up to 200 characters)." };
  if (!role || role.length > 120) return { error: "Enter their role, for example Photographer or Director of Photography." };
  const { supabase } = await loadSession();
  const { count } = await supabase.from("mkt_asset_credits").select("id", { count: "exact", head: true }).eq("asset_id", asset_id);
  const { error } = await supabase.from("mkt_asset_credits").insert({ asset_id, name, role, contact_id: isUuid(contact) ? contact : null, sort: (count ?? 0) * 10 });
  if (error) return { error: dbError(error, "The credit couldn't be added.") };
  refresh();
  return { done: `Credited ${name} (${role}).` };
}

export async function removeCredit(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown credit." };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_asset_credits").delete().eq("id", id);
  if (error) return { error: dbError(error, "The credit couldn't be removed.") };
  refresh();
  return { done: "Credit removed." };
}

// ---------------------------------------------------------------------------
// Attaching to content, campaigns and ideas
// ---------------------------------------------------------------------------

const TARGETS = { content: "content_id", campaign: "campaign_id", idea: "idea_id" } as const;

export async function attachAsset(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const asset_id = text(form.get("asset_id"));
  const role = text(form.get("role")) || "media";
  // Either "target" + "target_id", or one combined "to" value like "campaign:<id>".
  let target = text(form.get("target"));
  let targetId = text(form.get("target_id"));
  const to = text(form.get("to"));
  if (to) [target, targetId] = to.split(":");
  if (!isUuid(asset_id)) return { error: "Choose an asset." };
  if (!(target in TARGETS) || !isUuid(targetId ?? "")) return { error: "Choose where to attach it." };
  if (!LINK_ROLES.some((r) => r.key === role)) return { error: "Choose Media or Reference." };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_asset_links").insert({
    asset_id, role, [TARGETS[target as keyof typeof TARGETS]]: targetId, note: text(form.get("note")).slice(0, 500) || null,
  });
  if (error) return { error: error.code === "23505" ? "It's already attached there." : dbError(error, "It couldn't be attached.") };
  refresh();
  return { done: role === "media" ? "Attached as media." : "Attached as a reference." };
}

export async function detachAsset(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown attachment." };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_asset_links").delete().eq("id", id).select("id");
  if (error || !data?.length) return { error: dbError(error, "It couldn't be removed.") };
  refresh();
  return { done: "Removed. The asset stays in the library." };
}
