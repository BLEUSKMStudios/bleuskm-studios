import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken, isToken } from "@/lib/hub/links";
import type { HubRole } from "@/lib/hub/roles";

export type OpenInvite = { id: string; email: string; full_name: string; hub_role: HubRole };

/** The invitation a link belongs to, while it is open. */
export async function inviteByToken(token: string): Promise<OpenInvite | null> {
  const admin = createAdminClient();
  if (!admin || !isToken(token)) return null;
  const { data } = await admin.from("hub_invitations").select("id, email, full_name, hub_role")
    .eq("token_hash", hashToken(token)).eq("status", "pending").gt("expires_at", new Date().toISOString()).maybeSingle();
  return data as OpenInvite | null;
}
