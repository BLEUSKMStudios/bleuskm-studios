"use client";

import { useState } from "react";
import { HubForm } from "@/components/hub/HubForm";
import { SendId } from "@/components/hub/SendId";
import { TemplateMessage } from "@/components/hub/TemplateMessage";
import { emailRoster } from "@/lib/hub/team-mail-actions";
import { firstName } from "@/lib/hub/templates";

type Person = { id: string; full_name: string; email: string | null; position: string; department: string | null; team: string; status: string };
type T = { key: string; name: string; subject: string; body: string };

export function TeamComposer({ productionId, film, sender, people, templates, startKey, startIds }: {
  productionId: string; film: string; sender: string; people: Person[]; templates: T[]; startKey: string; startIds: string[];
}) {
  const reachable = people.filter((p) => p.email);
  const [picked, setPicked] = useState<Set<string>>(new Set(startIds.filter((i) => reachable.some((p) => p.id === i))));
  const only = (f: (p: Person) => boolean) => setPicked(new Set(reachable.filter(f).map((p) => p.id)));
  const flip = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const sample = people.find((p) => picked.has(p.id)) ?? null;
  const n = picked.size;
  const vars = { first_name: sample ? firstName(sample.full_name) : "", full_name: sample?.full_name, film, position: sample?.position, department: sample?.department, sender };
  return (
    <HubForm action={emailRoster} confirm={`Send this email to ${n} ${n === 1 ? "person" : "people"} now?`} resetOnDone onDone={() => setPicked(new Set())}>
      <SendId />
      <input type="hidden" name="production_id" value={productionId} />
      <fieldset className="wide field"><legend>Who gets it ({n})</legend>
        <p className="row-actions">
          <button type="button" className="chip" onClick={() => only((p) => ["confirmed", "wrapped"].includes(p.status))}>All confirmed</button>
          <button type="button" className="chip" onClick={() => only((p) => p.team === "cast" && p.status === "confirmed")}>Confirmed cast</button>
          <button type="button" className="chip" onClick={() => only((p) => p.team !== "cast" && p.status === "confirmed")}>Confirmed crew</button>
          <button type="button" className="chip" onClick={() => setPicked(new Set())}>None</button>
        </p>
        {people.map((p) => (
          <label key={p.id} className="small block">
            <input type="checkbox" name="team_id" value={p.id} checked={picked.has(p.id)} disabled={!p.email} onChange={() => flip(p.id)} />{" "}
            {p.full_name} · {p.position} · {p.status}{p.email ? "" : " (no email on the roster)"}
          </label>
        ))}
      </fieldset>
      <TemplateMessage templates={templates} vars={vars} previewFor={sample?.full_name} startKey={startKey} submit={n ? `Send to ${n} ${n === 1 ? "person" : "people"}` : "Choose who gets it"} disabled={n === 0} />
    </HubForm>
  );
}
