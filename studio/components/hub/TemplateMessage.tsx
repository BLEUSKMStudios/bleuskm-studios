"use client";

import { useState } from "react";
import { missing, render, unfinished, type Vars } from "@/lib/hub/templates";
import { Submit } from "@/components/hub/HubForm";

type T = { key: string; name: string; subject: string; body: string };

/** Template picker, subject, message, and a preview filled in for one person. */
export function TemplateMessage({ templates, vars, previewFor, startKey = "", subject: s0 = "", submit, disabled, rows = 12 }: {
  templates: T[]; vars: Vars; previewFor?: string; startKey?: string; subject?: string; submit: string; disabled?: boolean; rows?: number;
}) {
  const first = templates.find((t) => t.key === startKey);
  const [key, setKey] = useState(first?.key ?? "");
  const [subject, setSubject] = useState(first?.subject ?? s0);
  const [body, setBody] = useState(first?.body ?? "");
  const pick = (k: string) => {
    const t = templates.find((x) => x.key === k);
    setKey(k); setSubject(t?.subject ?? ""); setBody(t?.body ?? "");
  };
  const all = `${subject}\n${body}`;
  const none = missing(all, vars);
  const gap = unfinished(all);
  // Without a template this is an ordinary email: what you type is what goes out.
  const filled = /\{\{/.test(all);
  return (
    <>
      <input type="hidden" name="template_key" value={key} />
      <label className="field wide"><span>Template</span>
        <select value={key} onChange={(e) => pick(e.target.value)}>
          <option value="">Write my own…</option>
          {templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
        </select>
      </label>
      <label className="field wide"><span>Subject</span><input name="subject" required maxLength={300} value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
      <label className="field wide"><span>Message</span><textarea name="body" rows={rows} required maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      {gap && <p className="msg error wide">Replace “{gap}” before sending.</p>}
      {none.length > 0 && <p className="msg error wide">No value for: {none.map((k) => k.replace(/_/g, " ")).join(", ")}. Edit the text{previewFor ? "" : " or choose a person"} first.</p>}
      {filled && (
        <div className="preview wide" data-testid="preview">
          <p className="small">Preview{previewFor ? ` for ${previewFor}` : ""}</p>
          <p><strong>{render(subject, vars)}</strong></p>
          <div style={{ whiteSpace: "pre-wrap" }}>{render(body, vars)}</div>
        </div>
      )}
      <div className="wide form-actions"><Submit busy="Sending…" disabled={disabled || !!gap || none.length > 0}>{submit}</Submit></div>
    </>
  );
}
