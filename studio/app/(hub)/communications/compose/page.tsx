import Link from "next/link";
import { loadSession } from "@/lib/auth/session";
import { isUuid } from "@/lib/sections";
import { dbCheck, hubContext } from "@/lib/hub/data";
import { zohoConfigured } from "@/lib/hub/zoho";
import { commsSendBlockReason } from "@/lib/hub/env";
import { composeEmail } from "@/lib/hub/comms-actions";
import { NoAccess, PageHead } from "@/components/hub/Page";
import { HubForm } from "@/components/hub/HubForm";
import { SendId } from "@/components/hub/SendId";
import { TemplateMessage } from "@/components/hub/TemplateMessage";
import { emailTemplates } from "@/lib/hub/email-templates";
import { firstName } from "@/lib/hub/templates";
import { FromSelect, loadSenders } from "@/components/hub/FromSelect";

export const metadata = { title: "New email · BLEUSKM Studio OS" };

export default async function Compose({ searchParams }: { searchParams: Promise<{ to?: string; contact?: string; from?: string; subject?: string; template?: string }> }) {
  const { me } = await hubContext();
  if (!me.isOwner && !(await dbCheck(null, "communications", "edit"))) return <NoAccess what="new email (Studio-level Edit access to Communications)" />;
  const sp = await searchParams;
  const { supabase } = await loadSession();
  const [senders, templates] = await Promise.all([loadSenders(supabase, me.isOwner), emailTemplates("manual")]);
  let to = (sp.to ?? "").trim().toLowerCase().slice(0, 254);
  type Person = { id: string; full_name: string; email: string | null };
  let contact: Person | null = null;
  if (sp.contact && isUuid(sp.contact)) {
    const { data } = await supabase.from("contacts").select("id, full_name, email").eq("id", sp.contact).maybeSingle();
    contact = (data as Person | null) ?? null;
    if (contact?.email && !to) to = contact.email;
  }
  const blocked = commsSendBlockReason();
  return (
    <>
      <PageHead title="New email" lead={<><Link className="link" href="/communications?tab=inbox">Communications</Link> · sent through Zoho from a studio address, and kept on the person&apos;s timeline.</>} />
      <section className="panel">
        {!zohoConfigured() && <p className="msg">Zoho Mail isn&apos;t connected yet, so nothing can be sent.</p>}
        {blocked && <p className="msg">{blocked}</p>}
        <HubForm action={composeEmail}>
          <SendId />
          {contact && <input type="hidden" name="contact_id" value={contact.id} />}
          <FromSelect senders={senders} defaultKey={/^[a-z]+$/.test(sp.from ?? "") ? sp.from! : me.isOwner ? "studio" : "crew"} />
          <label className="field wide">
            <span>To{contact ? ` (${contact.full_name})` : ""}</span>
            <input name="to" type="email" required maxLength={254} defaultValue={to} />
          </label>
          <TemplateMessage submit="Send email" startKey={sp.template ?? ""} subject={(sp.subject ?? "").slice(0, 300)} previewFor={contact?.full_name}
            vars={{ first_name: contact ? firstName(contact.full_name) : "", full_name: contact?.full_name, sender: me.fullName }}
            templates={templates.filter((t) => t.key.startsWith("inquiry_") || !/\{\{(film|position|department)/.test(t.subject + t.body)).map(({ key, name, subject, body }) => ({ key, name, subject, body }))} />
        </HubForm>
      </section>
    </>
  );
}
