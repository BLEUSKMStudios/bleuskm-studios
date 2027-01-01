import Link from "next/link";
import { loadSession, requirePeopleManager } from "@/lib/auth/session";
import { hubContext } from "@/lib/hub/data";
import { isUuid } from "@/lib/sections";
import { INVITE_DAYS, invitableRoles, isHubRole, type HubRole } from "@/lib/hub/roles";
import { PageHead } from "@/components/hub/Page";
import { InviteForm } from "./InviteForm";

export const metadata = { title: "Invite someone · BLEUSKM Studio OS" };

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ role?: string; team?: string; contact?: string }> }) {
  const me = await requirePeopleManager();
  const sp = await searchParams;
  const { productions } = await hubContext();
  const { supabase } = await loadSession();
  const roles = invitableRoles(me.role);
  const start = { name: "", email: "", role: (isHubRole(sp.role) && roles.includes(sp.role) ? sp.role : roles.includes("crew") ? "crew" : roles[0]) as HubRole, productionId: "", teamId: "", jobTitle: "" };
  // Started from a roster entry or a contact: fill in what we already know.
  if (isUuid(sp.team ?? "")) {
    const { data: t } = await supabase.from("production_team").select("id, production_id, full_name, email, team, position").eq("id", sp.team!).maybeSingle();
    if (t) Object.assign(start, { name: t.full_name, email: t.email ?? "", role: t.team === "cast" ? "cast" : "crew", productionId: t.production_id, teamId: t.id, jobTitle: t.position });
  } else if (isUuid(sp.contact ?? "")) {
    const { data: c } = await supabase.from("contacts").select("full_name, email").eq("id", sp.contact!).maybeSingle();
    if (c) Object.assign(start, { name: c.full_name, email: c.email ?? "", ...(sp.role ? {} : { role: "network" }) });
  }
  return (
    <>
      <PageHead title="Invite someone" lead={<><Link className="link" href="/people">People &amp; Invitations</Link> · They get a personal link that works once and expires in {INVITE_DAYS} days.</>} />
      <section className="panel narrow">
        <InviteForm roles={roles} start={start} productions={productions.filter((p) => p.status !== "archived").map((p) => ({ id: p.id, title: p.title }))} />
      </section>
    </>
  );
}
