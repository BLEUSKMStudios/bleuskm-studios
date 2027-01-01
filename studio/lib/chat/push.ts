import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { isPushEndpoint, pushPayload, type Channel, type Message } from "./rules.ts";

const testHost = () => (process.env.VERCEL ? undefined : process.env.CHAT_PUSH_TEST_HOST);

type Keys = { public_key: string; private_key: string };

/**
 * The studio's own signing key for notifications. Made once, on first use,
 * and kept in a table only the server can read, so there's nothing to set up.
 */
export async function pushKeys(admin: SupabaseClient): Promise<Keys | null> {
  const read = async () => (await admin.from("chat_push_key").select("public_key, private_key").maybeSingle()).data as Keys | null;
  const have = await read();
  if (have) return have;
  const k = generateVAPIDKeys();
  await admin.from("chat_push_key").insert({ public_key: k.publicKey, private_key: k.privateKey }); // if two servers race, one insert wins
  return read();
}

/** Notifies the devices the database picks for this message. Never throws. */
export async function notifyMessage(admin: SupabaseClient, m: Message, c: Pick<Channel, "kind" | "name" | "production">, waitingOnly = false): Promise<number> {
  try {
    const [{ data: targets }, keys] = await Promise.all([
      admin.rpc("chat_push_targets", { p_message: m.id, p_only_waiting: waitingOnly }),
      pushKeys(admin),
    ]);
    const list = ((targets ?? []) as { subscription_id: string; endpoint: string; p256dh: string; auth: string }[]).filter((t) => isPushEndpoint(t.endpoint, testHost()));
    if (!list.length || !keys) return 0;
    const payload = JSON.stringify(pushPayload(m, c, waitingOnly));
    const gone: string[] = [];
    let sent = 0;
    await Promise.all(list.map(async (t) => {
      try {
        await sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, {
          vapidDetails: { subject: "https://studio.bleuskm.com", publicKey: keys.public_key, privateKey: keys.private_key },
          TTL: 24 * 3600, urgency: m.urgent || m.ack_required ? "high" : "normal", timeout: 8000,
        });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.push(t.subscription_id); // notifications were turned off on that device
        else console.error(`[chat] a notification wasn't accepted: ${code ?? "no answer"}`);
      }
    }));
    if (gone.length) await admin.from("chat_push_subscriptions").delete().in("id", gone);
    return sent;
  } catch {
    console.error("[chat] notifications could not be sent");
    return 0;
  }
}
