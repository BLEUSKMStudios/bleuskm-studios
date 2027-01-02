"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { loadSession, requireOwner, requirePeopleManager } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/sections";
import { formatStudioTime } from "./casting-core.ts";
import { writeBlockReason } from "./env.ts";
import { hashToken, newToken, publicBase } from "./links.ts";
import { EMAIL_RE } from "./mail-rules.ts";
import { sendTransactional } from "./mailer.ts";
import { firstName } from "./templates.ts";
import { INVITE_DAYS, ROLE_LABEL, invitableRoles, invitationEmail, isHubRole, memberKind, type HubRole } from "./roles.ts";

/** link: shown once, so it can be texted. Only its hash is stored. */
export type InviteState = { error?: string; done?: string; link?: string } | undefined;
const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

async function origin(): Promise<string> {
  const h = await headers();
  return publicBase(process.env, h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto"));
}

const fresh = () => ({ token: newToken(), expires: new Date(Date.now() + INVITE_DAYS * 86400_000).toISOString() });

type Invite = { id: string; email: string; full_name: string; hub_role: HubRole; job_title: string | null; contact_id: string | null };

/** Emails the link. Returns why not, or null when it went out. */
async function emailInvite(i: Invite, token: string, expires: string, inviter: string): Promise<string | null> {
  const admin = createAdminClient();
  if (!admin) return "Email isn't set up on this deployment (server key missing).";
  const { supabase } = await loadSession();
  const { data: rows } = await supabase.from("hub_invitation_productions").select("productions(title)").eq("invitation_id", i.id);
  const films = ((rows ?? []) as unknown as { productions: { title: string } | null }[]).map((r) => r.productions?.title).filter((t): t is string => !!t);
  const link = `${await origin()}/join/${token}`;
  const mail = invitationEmail({ firstName: firstName(i.full_name), role: i.hub_role, jobTitle: i.job_title, films, link, expires: formatStudioTime(expires), inviter });
  const r = await sendTransactional(admin, {
    identityKey: i.hub_role === "cast" ? "casting" : "crew", // the two senders already verified in Brevo
    to: { email: i.email, name: i.full_name }, subject: mail.subject, body: mail.body, redact: [token],
    idempotencyKey: `hub-invite:${i.id}:${hashToken(token).slice(0, 16)}`, contactId: i.contact_id,
    related: { table: "hub_invitations", id: i.id }, templateKey: "hub_invitation", sentByName: inviter,
    activityKind: "invitation.sent", activitySummary: `Studio OS invitation emailed to ${i.email} (${ROLE_LABEL[i.hub_role]})`,
  });
  if (r.status !== "sent") return r.reason;
  await supabase.from("hub_invitations").update({ emailed_at: new Date().toISOString() }).eq("id", i.id);
  return null;
}

/** Opens a production to someone who already has an account. */
async function addMember(productionId: string, userId: string, kind: string, teamId: string | null): Promise<boolean> {
  const { supabase } = await loadSession();
  const row = { kind, status: "active", ...(teamId ? { team_id: teamId } : {}) };
  const { data } = await supabase.from("production_members").update(row).eq("production_id", productionId).eq("user_id", userId).select("id");
  if (data?.length) return true;
  const { error } = await supabase.from("production_members").insert({ production_id: productionId, user_id: userId, ...row });
  return !error;
}

export async function invitePerson(_: InviteState, form: FormData): Promise<InviteState> {
  const me = await requirePeopleManager(); // checked on every post: a form can be sent from anywhere
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const email = text(form.get("email")).toLowerCase();
  const fullName = text(form.get("full_name"));
  const role = text(form.get("role"));
  const jobTitle = text(form.get("job_title")).slice(0, 120) || null;
  if (!fullName || fullName.length > 120) return { error: "Enter the person's name." };
  if (!EMAIL_RE.test(email) || email.length > 254) return { error: "Enter a valid email address." };
  if (!isHubRole(role) || !invitableRoles(me.role).includes(role)) return { error: "Choose what kind of account this is." };
  const kind = memberKind(role);
  const productions = kind ? [...new Set(form.getAll("production_id").map(text).filter(isUuid))].slice(0, 50) : [];
  if ((role === "cast" || role === "crew") && !productions.length) return { error: "Choose the production they're joining." };
  const { supabase } = await loadSession();

  // The roster entry this came from, when there is one (it ties the person to their department).
  const teamRow = isUuid(text(form.get("team_id")))
    ? (await supabase.from("production_team").select("id, production_id, status").eq("id", text(form.get("team_id"))).maybeSingle()).data
    : null;
  if (teamRow?.status === "released") return { error: "This person was released from the production. Change their roster status first." };
  const teamFor = (p: string) => (teamRow?.production_id === p ? (teamRow.id as string) : null);

  const { data: existing } = await supabase.from("profiles").select("id, full_name, status").eq("email", email).maybeSingle();
  if (existing) {
    if (existing.status !== "active") return { error: "That person's account is deactivated. The owner can reactivate it." };
    if (!productions.length) return { error: `${existing.full_name} already has an account.` };
    for (const p of productions) if (!(await addMember(p, existing.id as string, kind!, teamFor(p)))) return { error: "Couldn't add them to the production." };
    revalidatePath("/people");
    return { done: `${existing.full_name} already has an account, so they were added to the production straight away. No invitation is needed.` };
  }

  const { data: contact } = await supabase.from("contacts").select("id").eq("email", email).is("merged_into", null).maybeSingle();
  const { token, expires } = fresh();
  const { data: inv, error } = await supabase.from("hub_invitations").insert({
    email, full_name: fullName, hub_role: role, job_title: jobTitle, contact_id: contact?.id ?? null, token_hash: hashToken(token), expires_at: expires,
  }).select("id, email, full_name, hub_role, job_title, contact_id").single();
  if (error || !inv) {
    return { error: error?.code === "23505" ? "That email already has an invitation waiting. Use “Send again” in the list instead." : "The invitation couldn't be created. Try again." };
  }
  if (productions.length) {
    const { error: pErr } = await supabase.from("hub_invitation_productions").insert(productions.map((p) => ({ invitation_id: inv.id, production_id: p, kind, team_id: teamFor(p) })));
    if (pErr) {
      await supabase.from("hub_invitations").update({ status: "revoked" }).eq("id", inv.id);
      return { error: "The invitation couldn't be created for that production." };
    }
  }
  const why = form.get("send_email") === "on" ? await emailInvite(inv as Invite, token, expires, me.fullName) : "";
  revalidatePath("/people");
  const link = `${await origin()}/join/${token}`;
  if (why) return { done: `The invitation for ${fullName} is ready, but the email wasn't sent: ${why} You can text them the link below.`, link };
  return { done: why === null ? `Invitation emailed to ${email}. You can also text them the link below.` : `The invitation for ${fullName} is ready. Send them the link below.`, link };
}

/** A new link (the old one stops working), emailed unless asked for the link only. */
export async function renewInvite(_: InviteState, form: FormData): Promise<InviteState> {
  const me = await requirePeopleManager();
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const id = text(form.get("id"));
  if (!isUuid(id)) return { error: "Unknown invitation." };
  const { supabase } = await loadSession();
  const { token, expires } = fresh();
  const { data: inv } = await supabase.from("hub_invitations").update({ token_hash: hashToken(token), expires_at: expires })
    .eq("id", id).eq("status", "pending").select("id, email, full_name, hub_role, job_title, contact_id").maybeSingle();
  if (!inv) return { error: "This invitation was already used or cancelled." };
  const why = form.get("link_only") ? "" : await emailInvite(inv as Invite, token, expires, me.fullName);
  revalidatePath("/people");
  const link = `${await origin()}/join/${token}`;
  if (why) return { done: `The email wasn't sent: ${why} You can text them this new link.`, link };
  return { done: why === null ? `Sent again to ${inv.email as string}. Earlier links no longer work.` : "New link ready. Earlier links no longer work.", link };
}

export async function cancelInvite(_: InviteState, form: FormData): Promise<InviteState> {
  await requirePeopleManager();
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const { supabase } = await loadSession();
  const { data } = await supabase.from("hub_invitations").update({ status: "revoked" }).eq("id", text(form.get("id"))).eq("status", "pending").select("id");
  if (!data?.length) return { error: "This invitation was already used or cancelled." };
  revalidatePath("/people");
  return { done: "Cancelled. The link no longer works." };
}

export async function addToProduction(_: InviteState, form: FormData): Promise<InviteState> {
  await requirePeopleManager();
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const [userId, productionId, kind] = [text(form.get("user_id")), text(form.get("production_id")), text(form.get("kind"))];
  if (!isUuid(userId) || !isUuid(productionId)) return { error: "Choose a production." };
  if (!["cast", "crew", "team"].includes(kind)) return { error: "Choose cast, crew or team." };
  if (!(await addMember(productionId, userId, kind, null))) return { error: "Couldn't add them to the production." };
  revalidatePath("/people");
  return { done: "Added. They see this production's channels now." };
}

export async function removeFromProduction(_: InviteState, form: FormData): Promise<InviteState> {
  await requirePeopleManager();
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const { supabase } = await loadSession();
  const { data } = await supabase.from("production_members").update({ status: "revoked" }).eq("id", text(form.get("id"))).eq("status", "active").select("id");
  if (!data?.length) return { error: "They're no longer on that production." };
  revalidatePath("/people");
  return { done: "Removed. They no longer see that production." };
}

/** Owner only. The person's section access becomes the role's standard access. */
export async function changeRole(_: InviteState, form: FormData): Promise<InviteState> {
  await requireOwner();
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const [userId, role] = [text(form.get("user_id")), text(form.get("role"))];
  if (!isUuid(userId) || !isHubRole(role)) return { error: "Choose a role." };
  const { supabase } = await loadSession();
  const { error } = await supabase.rpc("set_hub_role", { p_user: userId, p_role: role });
  if (error) return { error: "The role couldn't be changed." };
  revalidatePath("/people");
  revalidatePath(`/settings/users/${userId}`);
  return { done: `Saved. Their role is ${ROLE_LABEL[role]}, with that role's standard access.` };
}
