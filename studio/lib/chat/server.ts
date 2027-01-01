import "server-only";

import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeFileName } from "@/lib/hub/script-files";
import { notifyMessage } from "./push.ts";
import { CHAT_BUCKET, MAX_CHAT_FILE, chatFileType, type Channel, type Message } from "./rules.ts";

export type PostInput = {
  channel: string; body: string; parent?: string | null; mentions?: string[]; mentionAll?: boolean;
  urgent?: boolean; ack?: boolean; kind?: Message["kind"]; refTable?: string | null; refId?: string | null; dates?: string[];
  files?: ({ path: string; name: string } | { document_id: string })[];
};

/** The database's own plain-language refusals are safe to show; anything else is not. */
export function sayError(e: { code?: string; message?: string } | null): string {
  if (e && (e.code === "42501" || e.code === "23514" || e.code === "P0001") && e.message && !/permission denied|violates|row-level/i.test(e.message)) return e.message;
  if (e?.code === "23505") return "There's already a channel with that name.";
  return "That didn't work. Try again.";
}

export function chatFilePath(channel: string, me: string, name: string): string {
  return `${channel}/${me}/${crypto.randomUUID()}-${safeFileName(name)}`;
}

/** What is really in storage for an uploaded file (the browser's word isn't taken for it). */
async function storedFile(admin: SupabaseClient, path: string, name: string) {
  const cut = path.lastIndexOf("/");
  const { data } = await admin.storage.from(CHAT_BUCKET).list(path.slice(0, cut), { search: path.slice(cut + 1), limit: 2 });
  const o = (data ?? []).find((x) => x.name === path.slice(cut + 1));
  const size = Number(o?.metadata?.size ?? 0);
  const mime = chatFileType(name);
  return o && mime && size <= MAX_CHAT_FILE ? { path, name: name.slice(0, 255), mime, size } : null;
}

/** Posts as the signed-in person (the database checks them), then notifies phones and computers. */
export async function postMessage(supabase: SupabaseClient, p: PostInput): Promise<{ id?: string; error?: string }> {
  const files: unknown[] = [];
  const admin = createAdminClient();
  for (const f of p.files ?? []) {
    if ("document_id" in f) { files.push({ document_id: f.document_id }); continue; }
    const real = admin && typeof f.path === "string" && typeof f.name === "string" && !f.path.includes("..") ? await storedFile(admin, f.path, f.name) : null;
    if (!real) return { error: "A file didn't finish uploading. Add it again." };
    files.push(real);
  }
  const { data: id, error } = await supabase.rpc("chat_post", {
    p_channel: p.channel, p_body: p.body, p_parent: p.parent ?? null, p_mentions: p.mentions ?? [], p_mention_all: !!p.mentionAll,
    p_urgent: !!p.urgent, p_ack: !!p.ack, p_kind: p.kind ?? "text", p_ref_table: p.refTable ?? null, p_ref_id: p.refId ?? null,
    p_dates: p.dates ?? [], p_files: files,
  });
  if (error || typeof id !== "string") return { error: sayError(error) };
  await notify(supabase, p.channel, id, p.parent ?? null);
  return { id };
}

/** Sends the notifications after the reply has gone out, so posting stays quick. */
export async function notify(supabase: SupabaseClient, channel: string, id: string, parent: string | null, waitingOnly = false): Promise<void> {
  const admin = createAdminClient();
  if (!admin) return;
  const [{ data: m }, { data: home }] = await Promise.all([
    supabase.rpc("chat_history", { p_channel: channel, p_parent: parent ?? id }),
    supabase.rpc("chat_home"),
  ]);
  const message = ((m ?? []) as Message[]).find((x) => x.id === id);
  const c = ((home ?? []) as Channel[]).find((x) => x.id === channel);
  if (!message || !c) return;
  after(() => notifyMessage(admin, message, c, waitingOnly));
}
