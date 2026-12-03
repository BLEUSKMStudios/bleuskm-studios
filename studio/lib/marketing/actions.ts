"use server";

import { revalidatePath } from "next/cache";
import { loadSession, requireOwner, requireSignedIn } from "@/lib/auth/session";
import { isUuid } from "@/lib/sections";
import { dbCheck } from "@/lib/hub/data";
import { writeBlockReason } from "@/lib/hub/env";
import { BRAND_FIELDS, parseBrand, parsePillar, parseSettings, sameBrand, type BrandDraft } from "./rules.ts";

// Every action checks again on the server: who is signed in, whether this
// deployment may save, and the database's own answer for the section. Row
// Level Security and the table triggers check a third time.

export type ActionState = { error?: string; done?: string } | undefined;
const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

async function guard(): Promise<string | null> {
  await requireSignedIn();
  const blocked = writeBlockReason();
  if (blocked) return blocked;
  if (!(await dbCheck(null, "marketing", "edit"))) return "You need Studio-level Edit access to Marketing.";
  return null;
}

const BRAND_COLUMNS = BRAND_FIELDS.map((f) => f.name).join(", ");

/** Saves Brand Intelligence as a new version (earlier versions are kept as they were). */
export async function saveBrandVersion(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const parsed = parseBrand(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data: row } = await supabase.from("mkt_brand_versions").select(`version, ${BRAND_COLUMNS}`).eq("is_current", true).maybeSingle();
  const current = row as unknown as (Record<string, string | null> & { version: number }) | null;
  const startedFrom = Number(text(form.get("based_on")));
  if (current && startedFrom && current.version !== startedFrom) {
    return { error: `Someone saved version ${current.version} while you were editing. Reload the page to see it, then make your changes again.` };
  }
  if (current && sameBrand(parsed.value, current as Partial<BrandDraft>)) return { done: "Nothing changed, so no new version was saved." };
  const { data, error } = await supabase.from("mkt_brand_versions").insert(parsed.value).select("version").single();
  if (error || !data) return { error: "Brand Intelligence couldn't be saved. Try again." };
  revalidatePath("/marketing", "layout");
  return { done: `Saved as version ${data.version}. Earlier versions are kept in the history below.` };
}

/** Makes an earlier version current again, by saving a copy of it as a new version. */
export async function restoreBrandVersion(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const version = Number(text(form.get("version")));
  if (!Number.isInteger(version) || version < 1) return { error: "Unknown version." };
  const { supabase } = await loadSession();
  const { data: row } = await supabase.from("mkt_brand_versions").select(`version, is_current, ${BRAND_COLUMNS}`).eq("version", version).maybeSingle();
  const old = row as unknown as (Record<string, unknown> & { is_current: boolean }) | null;
  if (!old) return { error: "That version wasn't found." };
  if (old.is_current) return { done: `Version ${version} is already the current one.` };
  const copy: Record<string, unknown> = { change_note: `Restored from version ${version}` };
  for (const f of BRAND_FIELDS) copy[f.name] = old[f.name];
  const { data, error } = await supabase.from("mkt_brand_versions").insert(copy).select("version").single();
  if (error || !data) return { error: "That version couldn't be restored. Try again." };
  revalidatePath("/marketing", "layout");
  return { done: `Version ${version} is current again (saved as version ${data.version}).` };
}

export async function addPillar(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const parsed = parsePillar(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { error } = await supabase.from("mkt_pillars").insert(parsed.value);
  if (error) return { error: error.code === "23505" ? "There's already a pillar with that name." : "The pillar couldn't be added." };
  revalidatePath("/marketing", "layout");
  return { done: `Added ${parsed.value.name}.` };
}

export async function savePillar(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown pillar." };
  const parsed = parsePillar(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_pillars").update(parsed.value).eq("id", id).select("id");
  if (error) return { error: error.code === "23505" ? "There's already a pillar with that name." : "The pillar couldn't be saved." };
  if (!data?.length) return { error: "The pillar couldn't be saved." };
  revalidatePath("/marketing", "layout");
  return { done: "Saved." };
}

/** Retires a pillar (kept, with its history) or brings it back. Nothing is deleted. */
export async function setPillarActive(_: ActionState, form: FormData): Promise<ActionState> {
  const g = await guard();
  if (g) return { error: g };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown pillar." };
  const active = text(form.get("active")) === "true";
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_pillars").update({ active }).eq("id", id).select("name");
  if (error || !data?.length) return { error: "The change couldn't be saved." };
  revalidatePath("/marketing", "layout");
  return { done: active ? `${data[0].name} is active again.` : `${data[0].name} is retired. It stays in the list and can be brought back.` };
}

/** Owner only: targets, the AI cap and model routing, and research limits. */
export async function saveMarketingSettings(_: ActionState, form: FormData): Promise<ActionState> {
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  await requireOwner();
  const parsed = parseSettings(form.entries());
  if (!parsed.ok) return { error: parsed.error };
  const { supabase } = await loadSession();
  const { data, error } = await supabase.from("mkt_settings").update(parsed.value).eq("id", true).select("id");
  if (error || !data?.length) return { error: "The settings couldn't be saved. Check the numbers and try again." };
  revalidatePath("/settings/marketing");
  revalidatePath("/marketing", "layout");
  return { done: "Marketing settings saved." };
}
