"use server";

import { revalidatePath } from "next/cache";
import { loadSession, requireSignedIn } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/sections";
import { dbCheck } from "./data.ts";
import { writeBlockReason } from "./env.ts";
import { EMAIL_RE } from "./mail-rules.ts";
import { sendTransactional } from "./mailer.ts";
import { firstName, notReady, placeholders, render } from "./templates.ts";
import { slugify } from "./labels.ts";

export type ActionState = { error?: string; done?: string } | undefined;
const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

/** Emails people on a production's roster, one personal email each (cast from casting@, crew from crew@). */
export async function emailRoster(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await requireSignedIn();
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const productionId = text(form.get("production_id"));
  if (!isUuid(productionId) || !(await dbCheck(productionId, "communications", "edit"))) return { error: "You need Edit access to Communications on this production." };
  const ids = [...new Set(form.getAll("team_id").map(text).filter(isUuid))].slice(0, 200);
  if (!ids.length) return { error: "Tick at least one person." };
  const subject = text(form.get("subject"));
  const body = text(form.get("body"));
  const sendId = text(form.get("send_id"));
  if (!/^[\w-]{8,64}$/.test(sendId)) return { error: "Reload the page and try again." };
  if (!subject || subject.length > 300) return { error: "Write a subject (up to 300 characters)." };
  if (!body || body.length > 20000) return { error: "Write a message (up to 20,000 characters)." };
  const admin = createAdminClient();
  if (!admin) return { error: "Email isn't set up on this deployment (server key missing)." };
  const { supabase } = await loadSession();
  const [{ data: people }, { data: prod }] = await Promise.all([
    supabase.from("production_team").select("id, full_name, email, position, department, team, status, contact_id").in("id", ids).eq("production_id", productionId).neq("status", "released"),
    supabase.from("productions").select("title").eq("id", productionId).maybeSingle(),
  ]);
  let sent = 0;
  let skipped = 0;
  const failed: string[] = [];
  const seen = new Set<string>();
  for (const p of people ?? []) {
    const email = ((p.email as string | null) ?? "").toLowerCase();
    if (!EMAIL_RE.test(email)) { failed.push(`${p.full_name}: no email address on the roster`); continue; }
    if (seen.has(email)) continue; // two positions, one email
    seen.add(email);
    const vars = { first_name: firstName(p.full_name as string), full_name: p.full_name as string, film: (prod?.title as string) ?? "", position: p.position as string, department: p.department as string | null, sender: me.fullName };
    const why = notReady(`${subject}\n${body}`, vars);
    if (why) { failed.push(`${p.full_name}: ${why}`); continue; }
    const r = await sendTransactional(admin, {
      identityKey: p.team === "cast" ? "casting" : "crew", to: { email, name: p.full_name as string },
      subject: render(subject, vars).replace(/\s+/g, " ").trim(), body: render(body, vars),
      idempotencyKey: `roster-email:${sendId}:${email}`, contactId: p.contact_id as string | null, productionId, section: "communications",
      templateKey: /^[a-z][a-z0-9_]{1,59}$/.test(text(form.get("template_key"))) ? text(form.get("template_key")) : null,
      related: { table: "production_team", id: p.id as string }, sentByName: me.fullName, activityKind: "email.sent",
    });
    if (r.status === "sent") sent++;
    else if (r.status === "skipped") skipped++;
    else failed.push(`${p.full_name}: ${r.reason}`);
  }
  revalidatePath("/communications");
  if (failed.length) return { error: `Sent ${sent}. Not sent: ${failed.slice(0, 5).join("; ")}${failed.length > 5 ? "…" : ""}` };
  return { done: `Sent ${sent} email${sent === 1 ? "" : "s"}.${skipped ? ` ${skipped} already had this exact email.` : ""}` };
}

const FIELDS: Record<"manual" | "automatic", string[]> = {
  manual: ["first_name", "full_name", "film", "position", "department", "sender"],
  automatic: ["first_name", "name", "film", "role", "email"],
};

/** Saves the wording of a studio-wide template, or adds one. Turning on automatic sending stays with the owner. */
export async function saveEmailTemplate(_: ActionState, form: FormData): Promise<ActionState> {
  await requireSignedIn();
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  if (!(await dbCheck(null, "communications", "edit"))) return { error: "You need Studio-level Edit access to Communications." };
  const id = text(form.get("id"));
  const name = text(form.get("name"));
  const subject = text(form.get("subject"));
  const body = text(form.get("body"));
  if (!name || name.length > 200) return { error: "Name the template." };
  if (!subject || subject.length > 300) return { error: "Enter a subject (up to 300 characters)." };
  if (!body || body.length > 50000) return { error: "Write the email." };
  const { supabase } = await loadSession();
  let usage: "manual" | "automatic" = "manual";
  if (id) {
    const { data } = isUuid(id) ? await supabase.from("email_templates").select("usage").eq("id", id).maybeSingle() : { data: null };
    if (!data) return { error: "Unknown template." };
    usage = data.usage as typeof usage;
  }
  const unknown = placeholders(`${subject}\n${body}`).filter((p) => !FIELDS[usage].includes(p));
  if (unknown.length) return { error: `Studio OS can't fill {{${unknown[0]}}}. Use: ${FIELDS[usage].map((f) => `{{${f}}}`).join(", ")}.` };
  const { error } = id
    ? await supabase.from("email_templates").update({ name, subject, body }).eq("id", id)
    : await supabase.from("email_templates").insert({ name, subject, body, usage: "manual", identity_key: "crew", key: `${(slugify(name).replace(/-/g, "_").replace(/^[^a-z]+/, "") || "template").slice(0, 45)}_${Date.now().toString(36)}` });
  if (error) return { error: "The template couldn't be saved." };
  revalidatePath("/communications");
  return { done: id ? `Saved ${name}.` : `Added ${name}.` };
}
