import "server-only";

import { loadSession } from "@/lib/auth/session";

export type EmailTemplate = { id: string; key: string; name: string; identity_key: string; subject: string; body: string; usage: "manual" | "automatic"; auto_send: boolean };

/** Studio-wide email templates this person can read, sendable ones first. */
export async function emailTemplates(usage?: "manual" | "automatic"): Promise<EmailTemplate[]> {
  const { supabase } = await loadSession();
  let q = supabase.from("email_templates").select("id, key, name, identity_key, subject, body, usage, auto_send").is("production_id", null);
  if (usage) q = q.eq("usage", usage);
  const { data } = await q.order("usage", { ascending: false }).order("name");
  return (data ?? []) as EmailTemplate[];
}
