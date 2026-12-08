"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { loadSession, requireSignedIn } from "@/lib/auth/session";
import { isUuid } from "@/lib/sections";
import { dbCheck } from "@/lib/hub/data";
import { writeBlockReason } from "@/lib/hub/env";
import {
  CONTENT_STATUSES, canMove, parseCampaign, parseContent, parseIdea, parsePublicUrl, parseSeries, parseVariant,
} from "./content-rules.ts";
import { canReschedule, parseDay, rescheduledIso } from "./calendar-rules.ts";
import { formatDay } from "@/lib/hub/dates";

// Campaigns, the idea bank, series and content. Every action checks again on
// the server: who is signed in, whether this deployment may save, and the
// database's own answer for the section. Row Level Security and the table
// triggers (status rules, owner approval, fingerprints) check a third time.

export type ActionState = { error?: string; done?: string } | undefined;
const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

async function guard(): Promise<string | null> {
  await requireSignedIn();
  const blocked = writeBlockReason();
  if (blocked) return blocked;
  if (!(await dbCheck(null, "marketing", "edit"))) return "You need Studio-level Edit access to Marketing.";
  return null;
}

/** Turns a database refusal into a sentence. Trigger messages are already written for people. */
function dbError(error: { code?: string; message?: string } | null, fallback: string): string {
  if (!error) return fallback;
  if (error.code === "23505") return "That name is already used.";
  if ((error.code === "23514" || error.code === "42501") && error.message && !/violates|policy|permission denied/i.test(error.message)) return error.message;
  if (error.code === "42501") return "You don't have access to do that.";
  return fallback;
}

const refresh = () => revalidatePath("/marketing", "layout");

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------

export async function createCampaign(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const parsed = parseCampaign(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_campaigns").insert(parsed.value).select("id").single();
  if (error || !data) return { error: dbError(error, "The campaign couldn't be created.") };
  refresh();
  redirect(`/marketing/campaigns/${data.id}?created=1`);
}

export async function saveCampaign(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown campaign." };
  const parsed = parseCampaign(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_campaigns").update(parsed.value).eq("id", id).select("id");
  if (error || !data?.length) return { error: dbError(error, "The campaign couldn't be saved.") };
  refresh();
  return { done: "Campaign saved." };
}

export async function deleteCampaign(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown campaign." };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_campaigns").delete().eq("id", id);
  if (error) return { error: dbError(error, "The campaign couldn't be deleted.") };
  refresh();
  redirect("/marketing/campaigns?deleted=1");
}

export async function linkToCampaign(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const campaign_id = text(form.get("campaign_id"));
  const contact_id = text(form.get("contact_id"));
  const email_campaign_id = text(form.get("email_campaign_id"));
  if (!isUuid(campaign_id)) return { error: "Unknown campaign." };
  const row = isUuid(contact_id) ? { campaign_id, contact_id } : isUuid(email_campaign_id) ? { campaign_id, email_campaign_id } : null;
  if (!row) return { error: "Choose a contact or an email campaign." };
  const note = text(form.get("note")).slice(0, 500);
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_campaign_links").insert({ ...row, note: note || null });
  if (error) return { error: error.code === "23505" ? "That's already linked." : dbError(error, "The link couldn't be added.") };
  refresh();
  return { done: "Linked." };
}

export async function unlinkFromCampaign(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown link." };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_campaign_links").delete().eq("id", id);
  if (error) return { error: dbError(error, "The link couldn't be removed.") };
  refresh();
  return { done: "Removed." };
}

// ---------------------------------------------------------------------------
// Series
// ---------------------------------------------------------------------------

export async function createSeries(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const parsed = parseSeries(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_series").insert(parsed.value);
  if (error) return { error: error.code === "23505" ? "There's already a series with that name." : dbError(error, "The series couldn't be added.") };
  refresh();
  return { done: `Added ${parsed.value.name}.` };
}

export async function saveSeries(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown series." };
  const parsed = parseSeries(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_series").update({ ...parsed.value, active: text(form.get("active")) !== "false" }).eq("id", id).select("id");
  if (error || !data?.length) return { error: error?.code === "23505" ? "There's already a series with that name." : dbError(error, "The series couldn't be saved.") };
  refresh();
  return { done: "Series saved." };
}

export async function setSeriesActive(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown series." };
  const active = text(form.get("active")) === "true";
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_series").update({ active }).eq("id", id).select("name");
  if (error || !data?.length) return { error: "The change couldn't be saved." };
  refresh();
  return { done: active ? `${data[0].name} is running again.` : `${data[0].name} is paused. It stays in the list.` };
}

// ---------------------------------------------------------------------------
// Ideas
// ---------------------------------------------------------------------------

export async function createIdea(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const parsed = parseIdea(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_ideas").insert(parsed.value);
  if (error) return { error: dbError(error, "The idea couldn't be saved.") };
  refresh();
  return { done: `Saved “${parsed.value.title}” to the idea bank.` };
}

export async function saveIdea(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown idea." };
  const parsed = parseIdea(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_ideas").update(parsed.value).eq("id", id).select("id");
  if (error || !data?.length) return { error: dbError(error, "The idea couldn't be saved.") };
  refresh();
  return { done: "Idea saved." };
}

const IDEA_COPY = "title, hook, description, pillar_id, category, track, tags, platforms, formats, visual_direction, series_id, campaign_id";

export async function duplicateIdea(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown idea." };
  const { supabase } = await loadSession();
  const { data: old } = await supabase.from("mkt_ideas").select(IDEA_COPY).eq("id", id).maybeSingle();
  if (!old) return { error: "That idea wasn't found." };
  const row = old as unknown as Record<string, unknown> & { title: string };
  const { data, error } = await supabase.from("mkt_ideas").insert({ ...row, title: `${row.title} (copy)`.slice(0, 200), status: "new" }).select("id").single();
  if (error || !data) return { error: dbError(error, "The idea couldn't be duplicated.") };
  refresh();
  redirect(`/marketing/ideas/${data.id}?copied=1`);
}

export async function deleteIdea(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown idea." };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_ideas").delete().eq("id", id);
  if (error) return { error: dbError(error, "The idea couldn't be deleted.") };
  refresh();
  redirect("/marketing/lab?deleted=1");
}

/** Makes a content draft from an idea, with a version for each platform the idea names. */
export async function ideaToContent(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown idea." };
  const { supabase } = await loadSession();
  const { data: idea } = await supabase.from("mkt_ideas").select("id, title, hook, description, category, pillar_id, series_id, campaign_id, platforms, formats, visual_direction").eq("id", id).maybeSingle();
  if (!idea) return { error: "That idea wasn't found." };
  const notes = [idea.description, idea.formats && `Formats: ${idea.formats}`, idea.visual_direction && `Visual direction: ${idea.visual_direction}`].filter(Boolean).join("\n\n");
  const { data: content, error } = await supabase.from("mkt_content").insert({
    title: idea.title, category: idea.category ?? "evergreen_editorial", pillar_id: idea.pillar_id, series_id: idea.series_id,
    campaign_id: idea.campaign_id, idea_id: idea.id, status: "draft", notes: notes || null,
  }).select("id").single();
  if (error || !content) return { error: dbError(error, "The content draft couldn't be created.") };
  const platforms = ((idea.platforms ?? []) as string[]).filter((p) => p !== "custom");
  if (platforms.length) {
    await supabase.from("mkt_content_variants").insert(platforms.map((platform) => ({ content_id: content.id, platform, caption: idea.hook ?? null })));
  }
  await supabase.from("mkt_ideas").update({ status: "used" }).eq("id", id);
  refresh();
  redirect(`/marketing/content/${content.id}?fromIdea=1`);
}

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------

export async function createContent(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const parsed = parseContent(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const start = text(form.get("status")) === "idea" ? "idea" : "draft";
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_content").insert({ ...parsed.value, status: start }).select("id").single();
  if (error || !data) return { error: dbError(error, "The content couldn't be created.") };
  const platform = text(form.get("first_platform"));
  if (["instagram", "tiktok", "echos", "newsletter"].includes(platform)) {
    await supabase.from("mkt_content_variants").insert({ content_id: data.id, platform });
  }
  refresh();
  redirect(`/marketing/content/${data.id}?created=1`);
}

export async function saveContent(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown content." };
  const parsed = parseContent(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_content").update(parsed.value).eq("id", id).select("status");
  if (error || !data?.length) return { error: dbError(error, "The content couldn't be saved.") };
  refresh();
  return { done: data[0].status === "needs_revision" ? "Saved. It changed after submission or approval, so it now needs to be submitted again." : "Saved." };
}

export async function saveVariant(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const contentId = text(form.get("content_id"));
  const id = text(form.get("id"));
  if (!isUuid(contentId)) return { error: "Unknown content." };
  const parsed = parseVariant(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const q = isUuid(id)
    ? supabase.from("mkt_content_variants").update(parsed.value).eq("id", id).eq("content_id", contentId).select("id")
    : supabase.from("mkt_content_variants").insert({ ...parsed.value, content_id: contentId }).select("id");
  const { data, error } = await q;
  if (error || !data?.length) return { error: error?.code === "23505" ? "This content already has a version for that platform." : dbError(error, "The platform version couldn't be saved.") };
  const { data: c } = await supabase.from("mkt_content").select("status").eq("id", contentId).maybeSingle();
  refresh();
  return { done: c?.status === "needs_revision" ? "Saved. It changed after submission or approval, so it now needs to be submitted again." : isUuid(id) ? "Saved." : "Platform added." };
}

export async function deleteVariant(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown platform version." };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_content_variants").delete().eq("id", id);
  if (error) return { error: dbError(error, "The platform version couldn't be removed.") };
  refresh();
  return { done: "Removed." };
}

/** Moves content to another status. The database decides whether the move (and who makes it) is allowed. */
export async function moveContent(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  const to = text(form.get("to"));
  if (!isUuid(id) || !CONTENT_STATUSES.some((s) => s.key === to) || to === "published") return { error: "Unknown change." };
  const { supabase } = await loadSession();
  const { data: cur } = await supabase.from("mkt_content").select("status").eq("id", id).maybeSingle();
  if (!cur) return { error: "That content wasn't found." };
  if (!canMove(cur.status as string, to)) return { error: "That change isn't possible from here. Reload the page to see where it stands now." };
  const patch: Record<string, unknown> = { status: to };
  if (to === "needs_revision" || to === "rejected") {
    const note = text(form.get("note")).slice(0, 2000);
    if (!note) return { error: "Say what needs to change (it's shown to whoever is working on it)." };
    patch.review_note = note;
  }
  const { data, error } = await supabase.from("mkt_content").update(patch).eq("id", id).select("status");
  if (error || !data?.length) return { error: dbError(error, "The change couldn't be saved.") };
  refresh();
  const label = CONTENT_STATUSES.find((s) => s.key === data[0].status)?.label ?? data[0].status;
  return { done: `Now: ${label}.` };
}

/** Records the public link and marks content published (manual publishing; nothing is posted from here). */
export async function markPublished(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown content." };
  const url = parsePublicUrl(text(form.get("published_url")));
  if (!url) return { error: "Paste the public link to the post (it starts with https://)." };
  if (text(form.get("confirm")) !== "on") return { error: "Tick the box to confirm it's live at that link." };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_content").update({ status: "published", published_url: url }).eq("id", id).select("id");
  if (error || !data?.length) return { error: dbError(error, "It couldn't be marked published.") };
  refresh();
  return { done: "Marked published, with the link recorded." };
}

/**
 * Moves content to another day on the calendar, keeping its time of day
 * (studio time). An empty day takes it off the calendar. Only the date
 * changes: the approved wording, its fingerprint and the approval stay as
 * they are. Published, archived, cancelled and rejected content keep their date.
 */
export async function rescheduleContent(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  const rawDay = text(form.get("day"));
  if (!isUuid(id)) return { error: "Unknown content." };
  const day = rawDay ? parseDay(rawDay) : null;
  if (rawDay && !day) return { error: "That isn't a date." };
  const { supabase } = await loadSession();
  const { data: cur } = await supabase.from("mkt_content").select("status, planned_at, title").eq("id", id).maybeSingle();
  if (!cur) return { error: "That content wasn't found." };
  if (!canReschedule(cur.status as string)) return { error: `“${cur.title}” is ${String(cur.status).replace(/_/g, " ")}, so its date stays as it is.` };
  const planned_at = day ? rescheduledIso(cur.planned_at as string | null, day) : null;
  if (day && !planned_at) return { error: "That isn't a date." };
  const { data, error } = await supabase.from("mkt_content").update({ planned_at }).eq("id", id).select("id");
  if (error || !data?.length) return { error: dbError(error, "The new date couldn't be saved.") };
  refresh();
  return { done: day ? `Moved “${cur.title}” to ${formatDay(day)}.` : `“${cur.title}” is off the calendar now.` };
}

const CONTENT_COPY = "title, category, custom_category, pillar_id, series_id, campaign_id, production_id, notes";
const VARIANT_COPY = "platform, custom_platform, format, caption, script, hashtags, cta, carousel_outline, media_notes";

/** Copies content and its platform versions into a new draft. */
export async function duplicateContent(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown content." };
  const { supabase } = await loadSession();
  const [{ data: old }, { data: variants }] = await Promise.all([
    supabase.from("mkt_content").select(CONTENT_COPY).eq("id", id).maybeSingle(),
    supabase.from("mkt_content_variants").select(VARIANT_COPY).eq("content_id", id),
  ]);
  if (!old) return { error: "That content wasn't found." };
  const row = old as unknown as Record<string, unknown> & { title: string };
  const { data, error } = await supabase.from("mkt_content").insert({ ...row, title: `${row.title} (copy)`.slice(0, 200), status: "draft" }).select("id").single();
  if (error || !data) return { error: dbError(error, "The content couldn't be duplicated.") };
  if (variants?.length) {
    const { error: vErr } = await supabase.from("mkt_content_variants").insert((variants as unknown as Record<string, unknown>[]).map((v) => ({ ...v, content_id: data.id })));
    if (vErr) return { error: "The copy was made, but its platform versions couldn't be copied." };
  }
  refresh();
  redirect(`/marketing/content/${data.id}?copied=1`);
}

export async function deleteContent(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown content." };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_content").delete().eq("id", id).select("id");
  if (error || !data?.length) return { error: dbError(error, "The content couldn't be deleted.") };
  refresh();
  redirect("/marketing/content?deleted=1");
}
