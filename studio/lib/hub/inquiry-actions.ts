"use server";

import { revalidatePath } from "next/cache";
import { loadSession, requireSignedIn } from "@/lib/auth/session";
import { isUuid } from "@/lib/sections";
import { dbCheck } from "./data.ts";
import { writeBlockReason } from "./env.ts";

export type ActionState = { error?: string; done?: string } | undefined;

/** Marks a project inquiry handled, or open again. What the person wrote is never changed. */
export async function setInquiryHandled(_: ActionState, form: FormData): Promise<ActionState> {
  await requireSignedIn();
  const blocked = writeBlockReason();
  if (blocked) return { error: blocked };
  const id = String(form.get("id") ?? "");
  if (!isUuid(id) || !(await dbCheck(null, "contacts", "edit"))) return { error: "You need Edit access to Contacts." };
  const { supabase } = await loadSession();
  const { data } = await supabase.from("intake_submissions").update({ handled_at: form.get("handled") === "1" ? new Date().toISOString() : null })
    .eq("id", id).in("kind", ["inquiry", "client_inquiry"]).select("id");
  if (!data?.length) return { error: "Couldn't update this inquiry." };
  revalidatePath("/applications");
  revalidatePath("/");
  return { done: form.get("handled") === "1" ? "Marked handled." : "Open again." };
}
