import { NextResponse, type NextRequest } from "next/server";
import { loadSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeBlockReason } from "@/lib/hub/env";
import { isUuid } from "@/lib/sections";
import { chatFilePath, notify, postMessage, sayError, type PostInput } from "@/lib/chat/server";
import { pushKeys } from "@/lib/chat/push";
import { CHAT_BUCKET, MAX_CHAT_FILE, chatFileType, isPushEndpoint } from "@/lib/chat/rules";

export const dynamic = "force-dynamic";

// The Messages app's one address. Everything runs as the signed-in person;
// the database functions decide what they may see or do.
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const signedOut = () => json({ error: "Your session ended. Sign in again." }, 401);

export async function GET(req: NextRequest) {
  const { supabase, me, decision } = await loadSession();
  if (decision.kind !== "allow" || !me) return signedOut();
  const q = req.nextUrl.searchParams;
  const view = q.get("v");
  const id = q.get("id");
  const needId = () => isUuid(id);
  const call = async (fn: string, args: Record<string, unknown> = {}) => {
    const { data, error } = await supabase.rpc(fn, args);
    return error ? json({ error: sayError(error) }, 400) : data === null ? json({ error: "You don't have access to this conversation." }, 404) : json({ data });
  };
  switch (view) {
    case "home": return call("chat_home");
    case "badge": return call("chat_badge");
    case "me": return call("chat_for_me");
    case "contacts": return call("chat_contacts");
    case "managed": return call("chat_managed");
    case "search": return call("chat_search", { p_query: (q.get("q") ?? "").slice(0, 100), p_channel: needId() ? id : null });
    case "push-key": {
      const admin = createAdminClient();
      const keys = admin ? await pushKeys(admin) : null;
      return keys ? json({ data: keys.public_key }) : json({ error: "Notifications aren't available on this deployment." }, 503);
    }
  }
  if (!needId()) return json({ error: "Not found" }, 404);
  switch (view) {
    case "history": {
      const t = q.get("t");
      const before = q.get("before");
      return call("chat_history", { p_channel: id, p_parent: isUuid(t) ? t : null, p_before: before && !Number.isNaN(Date.parse(before)) ? before : null, p_limit: isUuid(t) ? 200 : 50 });
    }
    case "pins": return call("chat_pins", { p_channel: id });
    case "files": return call("chat_files", { p_channel: id });
    case "people": return call("chat_people", { p_channel: id });
    case "addable": return call("chat_addable", { p_channel: id });
    case "responses": return call("chat_responses", { p_message: id });
  }
  return json({ error: "Not found" }, 404);
}

const str = (v: unknown, max = 9000) => (typeof v === "string" ? v.slice(0, max) : "");
const uuids = (v: unknown) => (Array.isArray(v) ? v.filter(isUuid).slice(0, 200) : []);

export async function POST(req: NextRequest) {
  // Only this site's own pages may post here.
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || origin.replace(/^https?:\/\//, "") !== host || !req.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Not allowed" }, 403);
  const { supabase, me, decision } = await loadSession();
  if (decision.kind !== "allow" || !me) return signedOut();
  const blocked = writeBlockReason();
  if (blocked) return json({ error: blocked }, 403);
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return json({ error: "Not understood" }, 400);
  const id = isUuid(b.id) ? b.id : null;
  const run = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase.rpc(fn, args);
    return error ? json({ error: sayError(error) }, 400) : json({ data: data ?? true });
  };

  switch (b.op) {
    case "subscribe": {
      const s = b.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
      const admin = createAdminClient();
      if (!admin || !s || !isPushEndpoint(s.endpoint, process.env.VERCEL ? undefined : process.env.CHAT_PUSH_TEST_HOST) || !str(s.keys?.p256dh, 201) || !str(s.keys?.auth, 101)) return json({ error: "This browser's notifications can't be used." }, 400);
      // One row per device: it follows whoever signed in on it last.
      const { error } = await admin.from("chat_push_subscriptions").upsert(
        { user_id: me.id, endpoint: s.endpoint, p256dh: str(s.keys!.p256dh, 200), auth: str(s.keys!.auth, 100), device: str(b.device, 120) || null }, { onConflict: "endpoint" });
      return error ? json({ error: "Notifications couldn't be turned on. Try again." }, 400) : json({ data: true });
    }
    case "unsubscribe": {
      const admin = createAdminClient();
      if (admin) await admin.from("chat_push_subscriptions").delete().eq("user_id", me.id).eq("endpoint", str(b.endpoint, 1000));
      return json({ data: true });
    }
    case "dm": return isUuid(b.user) ? run("chat_open_dm", { p_user: b.user }) : json({ error: "Choose a person." }, 400);
    case "group": return run("chat_create_group", { p_name: str(b.name, 80), p_users: uuids(b.users) });
    case "channel":
      return run("chat_create_channel", {
        p_type: str(b.type, 20), p_name: str(b.name, 80), p_topic: str(b.topic, 300), p_production: isUuid(b.production) ? b.production : null,
        p_department: str(b.department, 120) || null, p_managers_only: b.managersOnly === true,
      });
    case "setup": return isUuid(b.production) ? run("chat_setup_production", { p_production: b.production }) : json({ error: "Choose a production." }, 400);
  }
  if (!id) return json({ error: "Not understood" }, 400);
  switch (b.op) {
    case "post": {
      const files = (Array.isArray(b.files) ? b.files : []).filter((f): f is { path: string; name: string } => typeof f?.path === "string" && typeof f?.name === "string");
      const out = await postMessage(supabase, {
        channel: id, body: str(b.body), parent: isUuid(b.parent) ? b.parent : null, mentions: uuids(b.mentions), mentionAll: b.mentionAll === true,
        urgent: b.urgent === true, ack: b.ack === true, kind: b.kind === "availability" ? "availability" : "text",
        dates: (Array.isArray(b.dates) ? b.dates : []).filter((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 31), files,
      } satisfies PostInput);
      return out.error ? json({ error: out.error }, 400) : json({ data: out.id });
    }
    case "upload": {
      const name = str(b.name, 255);
      const size = Number(b.size);
      if (!chatFileType(name)) return json({ error: "That kind of file can't be sent. Use a PDF, Office file, image, audio or short video." }, 400);
      if (!(size > 0) || size > MAX_CHAT_FILE) return json({ error: "Files can be up to 25 MB. For bigger files, share a Google Drive link." }, 400);
      // Row Level Security: a channel you can't read doesn't come back.
      const { data: c } = await supabase.from("chat_channels").select("id").eq("id", id).maybeSingle();
      const admin = createAdminClient();
      if (!c || !admin) return json({ error: "Files can't be added here." }, 403);
      const { data, error } = await admin.storage.from(CHAT_BUCKET).createSignedUploadUrl(chatFilePath(id, me.id, name));
      return error || !data ? json({ error: "The upload couldn't start. Try again." }, 400) : json({ data: { path: data.path, token: data.token } });
    }
    case "edit": return run("chat_edit", { p_message: id, p_body: str(b.body) });
    case "delete": {
      const { data, error } = await supabase.rpc("chat_delete", { p_message: id });
      if (error) return json({ error: sayError(error) }, 400);
      const paths = (data ?? []) as string[];
      if (paths.length) await createAdminClient()?.storage.from(CHAT_BUCKET).remove(paths);
      return json({ data: true });
    }
    case "pin": return run("chat_pin", { p_message: id, p_pinned: b.on === true });
    case "ack": return run("chat_ack", { p_message: id });
    case "answer": return run("chat_answer", { p_message: id, p_day: str(b.day, 10), p_answer: str(b.answer, 5) });
    case "remind": {
      const { data, error } = await supabase.rpc("chat_responses", { p_message: id });
      const { data: m } = await supabase.from("chat_messages").select("channel_id, ack_required").eq("id", id).maybeSingle();
      if (error || !data || !m?.ack_required) return json({ error: "Only the sender can send a reminder." }, 403);
      const waiting = (data as { at: string | null }[]).filter((r) => !r.at).length;
      if (waiting) await notify(supabase, m.channel_id as string, id, null, true);
      return json({ data: waiting });
    }
    case "read": return run("chat_read", { p_channel: id });
    case "notify": return run("chat_notify", { p_channel: id, p_level: str(b.level, 10) });
    case "update": return run("chat_update_channel", { p_channel: id, p_name: str(b.name, 80), p_topic: str(b.topic, 300), p_managers_only: b.managersOnly === true, p_archived: b.archived === true });
    case "add": return run("chat_add_members", { p_channel: id, p_users: uuids(b.users) });
    case "remove": return isUuid(b.user) ? run("chat_remove_member", { p_channel: id, p_user: b.user }) : json({ error: "Choose a person." }, 400);
  }
  return json({ error: "Not understood" }, 400);
}
