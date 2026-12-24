"use server";

import { revalidatePath } from "next/cache";
import { loadSession, requireOwner } from "@/lib/auth/session";
import { writeBlockReason } from "@/lib/hub/env";
import { isUuid } from "@/lib/sections";
import { makeToken, SCOPES } from "./rules.ts";

// Settings, Integrations. The database checks again that this is the owner,
// signed in with the second step.
export type IntegrationState = { error?: string; done?: string; token?: string } | undefined;

const PAGE = "/settings/integrations";
const said = (m: string | undefined, fallback: string) => (m && /^(Two tokens|A token lasts)/.test(m) ? m : fallback);

export async function saveIntegrationAccess(_: IntegrationState, form: FormData): Promise<IntegrationState> {
  { const blocked = writeBlockReason(); if (blocked) return { error: blocked }; }
  await requireOwner();
  const productions = form.getAll("production").map(String);
  if (!productions.every(isUuid)) return { error: "Unknown production." };
  const { supabase } = await loadSession();
  const { error } = await supabase.rpc("integration_set_access", { p_enabled: form.get("enabled") === "on", p_productions: productions });
  if (error) return { error: "That couldn't be saved. Try again." };
  revalidatePath(PAGE);
  return { done: "Saved. It applies to the next request." };
}

export async function issueToken(_: IntegrationState, form: FormData): Promise<IntegrationState> {
  { const blocked = writeBlockReason(); if (blocked) return { error: blocked }; }
  await requireOwner();
  const { token, hash } = makeToken();
  const { supabase } = await loadSession();
  const { error } = await supabase.rpc("integration_issue_token", { p_token_hash: hash, p_days: form.get("days") === "90" ? 90 : 30, p_scopes: [...SCOPES] });
  if (error) return { error: said(error.message, "The token couldn't be made. Try again.") };
  revalidatePath(PAGE);
  return { token };
}

export async function revokeToken(_: IntegrationState, form: FormData): Promise<IntegrationState> {
  { const blocked = writeBlockReason(); if (blocked) return { error: blocked }; }
  await requireOwner();
  const id = String(form.get("id") ?? "");
  if (!isUuid(id)) return { error: "Unknown token." };
  const { supabase } = await loadSession();
  const { error } = await supabase.rpc("integration_revoke_token", { p_id: id });
  if (error) return { error: "The token couldn't be revoked. Try again." };
  revalidatePath(PAGE);
  return { done: "Revoked. It no longer works." };
}
