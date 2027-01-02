"use server";

import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { writeBlockReason } from "@/lib/hub/env";
import { hashToken } from "@/lib/hub/links";
import { homeFor } from "@/lib/hub/roles";
import { passwordProblem } from "./decide.ts";
import { inviteByToken } from "./join.ts";
import type { FormState } from "./actions.ts";

const raw = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");
const GONE = "This invitation has expired or was already used. Ask the person who invited you for a new link.";

/**
 * Accepts an invitation: creates the account with the chosen password, gives
 * it exactly what the invitation says (in one database step) and signs in.
 */
export async function acceptInvitation(_: FormState, form: FormData): Promise<FormState> {
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const token = raw(form.get("token"));
  const password = raw(form.get("password"));
  const problem = passwordProblem(password, raw(form.get("confirm")));
  if (problem) return { error: problem };
  const invite = await inviteByToken(token);
  const admin = createAdminClient();
  if (!invite || !admin) return { error: GONE };
  const { data, error } = await admin.auth.admin.createUser({
    email: invite.email, password, email_confirm: true, user_metadata: { full_name: invite.full_name },
  });
  if (error || !data.user) {
    return { error: /already|exists|registered/i.test(error?.message ?? "") ? "This email already has an account. Sign in instead, or reset your password." : "That password couldn't be used. Try a different one." };
  }
  const { error: acceptError } = await admin.rpc("accept_hub_invitation", { p_token_hash: hashToken(token), p_user: data.user.id });
  if (acceptError) {
    await admin.auth.admin.deleteUser(data.user.id); // the account made a moment ago, with nothing in it
    return { error: GONE };
  }
  const supabase = await createServerSupabase();
  const { error: signInError } = await supabase.auth.signInWithPassword({ email: invite.email, password });
  redirect(signInError ? "/login" : homeFor(invite.hub_role));
}
