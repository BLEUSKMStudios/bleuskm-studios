"use server";

import { revalidatePath } from "next/cache";
import { requireSignedIn, loadSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeBlockReason } from "@/lib/hub/env";
import { isUuid } from "@/lib/sections";
import { loadSheet } from "@/lib/callsheets/data";
import { buildCallSheetPdf } from "@/lib/callsheets/pdf";
import { pdfName } from "@/lib/callsheets/sheet";
import type { ActionState } from "@/lib/hub/user-actions";
import { chatFilePath, postMessage, type PostInput } from "./server.ts";
import { CHAT_BUCKET, SHARE_KIND } from "./rules.ts";

/** Posts a call sheet, a schedule date or a document to a production channel. The database checks access to both. */
export async function shareToChannel(_s: ActionState, form: FormData): Promise<ActionState> {
  await requireSignedIn();
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const table = String(form.get("table") ?? ""), id = String(form.get("id") ?? ""), channel = String(form.get("channel") ?? "");
  const body = String(form.get("body") ?? "").trim();
  if (!Object.hasOwn(SHARE_KIND, table) || !isUuid(id)) return { error: "Unknown record." };
  if (!isUuid(channel)) return { error: "Choose a channel." };
  const { supabase, me } = await loadSession();
  if (!me) return { error: "Sign in again." };

  const files: PostInput["files"] = [];
  let uploaded: string | null = null;
  const admin = createAdminClient();
  if (table === "call_sheets") {
    const loaded = await loadSheet(supabase, id);
    if (!loaded || !admin) return { error: "That call sheet isn't available." };
    // Nothing is stored for a channel the person can't post in.
    const { data: home } = await supabase.rpc("chat_home");
    if (!((home ?? []) as { id: string; can_manage: boolean }[]).some((c) => c.id === channel && c.can_manage)) return { error: "You can't post in that channel." };
    const name = pdfName(loaded.sheet);
    uploaded = chatFilePath(channel, me.id, name);
    const { error } = await admin.storage.from(CHAT_BUCKET).upload(uploaded, Buffer.from(await buildCallSheetPdf(loaded.sheet)), { contentType: "application/pdf" });
    if (error) return { error: "The PDF couldn't be added. Try again." };
    files.push({ path: uploaded, name });
  } else if (table === "documents") {
    const { data } = await supabase.from("documents").select("storage_path").eq("id", id).maybeSingle();
    if (data?.storage_path) files.push({ document_id: id });
  }
  const r = await postMessage(supabase, {
    channel, body, files, kind: SHARE_KIND[table as keyof typeof SHARE_KIND], refTable: table, refId: id,
    ack: form.get("ack") === "on", urgent: form.get("urgent") === "on",
  });
  if (r.error) {
    if (uploaded && admin) await admin.storage.from(CHAT_BUCKET).remove([uploaded]);
    return { error: r.error };
  }
  revalidatePath("/", "layout");
  return { done: "Posted. Everyone in the channel has been notified." };
}
