import { Suspense } from "react";
import { loadSession } from "@/lib/auth/session";
import { hubContext } from "@/lib/hub/data";
import { holdsSection } from "@/lib/hub/nav";
import { managesPeople, messagesOnly } from "@/lib/hub/roles";
import type { Channel } from "@/lib/chat/rules";
import { Messenger } from "@/components/chat/Messenger";
import { PageHead } from "@/components/hub/Page";
import "@/components/chat/chat.css";

export const metadata = { title: "Messages · BLEUSKM Studio OS" };

// The internal communications network. Every address under /messages opens the
// same app; the database decides what this person can see in it.
export default async function MessagesPage() {
  const { me, grants, productions } = await hubContext();
  const { supabase } = await loadSession();
  const { data, error } = await supabase.rpc("chat_home");
  if (error) {
    return <><PageHead title="Messages" /><section className="panel"><div className="empty-state"><h3>Messages isn&apos;t available right now</h3><p className="small">Try again in a minute.</p></div></section></>;
  }
  const memberOnly = messagesOnly(me.role);
  const runs = memberOnly ? [] : productions.filter((p) => p.status !== "archived" && (me.isOwner || grants.some((g) => g.section_key === "communications" && g.production_id === p.id && g.level === "edit")));
  const { data: departments } = runs.length ? await supabase.from("production_departments").select("production_id, name").in("production_id", runs.map((p) => p.id)).order("sort") : { data: [] };
  return (
    <Suspense>
      <Messenger
        meId={me.id}
        initial={(data ?? []) as Channel[]}
        productions={runs.map((p) => ({ id: p.id, title: p.title, departments: (departments ?? []).filter((d) => d.production_id === p.id).map((d) => d.name as string) }))}
        studioManager={me.isOwner || me.role === "coordinator"}
        emailHref={!memberOnly && (me.isOwner || holdsSection(grants, "communications")) ? "/communications" : null}
        inviteHref={managesPeople(me.role) ? "/people" : null}
      />
    </Suspense>
  );
}
