"use client";

import { useActionState, useState } from "react";
import type { InviteState } from "@/lib/hub/invite-actions";

/** The result of an invitation: the message, and the link to copy (shown once). */
export function InviteResult({ state }: { state: InviteState }) {
  const [copied, setCopied] = useState("");
  if (!state) return null;
  return (
    <>
      {state.error && <p className="msg error wide" role="alert">{state.error}</p>}
      {state.done && <p className="msg wide" role="status">{state.done}</p>}
      {state.link && (
        <div className="wide field">
          <label><span>Personal invitation link (shown once)</span><input readOnly value={state.link} onFocus={(e) => e.target.select()} /></label>
          <button type="button" className="btn btn-quiet btn-inline" style={{ marginTop: 8 }}
            onClick={async () => { try { await navigator.clipboard.writeText(state.link!); setCopied(state.link!); } catch { setCopied(""); } }}>
            {copied === state.link ? "Copied" : "Copy link"}
          </button>
        </div>
      )}
    </>
  );
}

/** Buttons for one waiting invitation. */
export function InviteTools({ id, name, renew, cancel }: {
  id: string; name: string;
  renew: (s: InviteState, f: FormData) => Promise<InviteState>;
  cancel: (s: InviteState, f: FormData) => Promise<InviteState>;
}) {
  const [sent, renewAction, renewing] = useActionState(renew, undefined);
  const [gone, cancelAction, cancelling] = useActionState(cancel, undefined);
  const busy = renewing || cancelling;
  return (
    <div>
      <div className="actions-row">
        <form action={renewAction}><input type="hidden" name="id" value={id} />
          <button className="btn btn-inline btn-quiet" disabled={busy}>{renewing ? "Working…" : "Send again"}</button>{" "}
          <button className="btn btn-inline btn-quiet" name="link_only" value="1" disabled={busy}>Get a new link</button>
        </form>
        <form action={cancelAction} onSubmit={(e) => { if (!window.confirm(`Cancel the invitation for ${name}? The link stops working.`)) e.preventDefault(); }}>
          <input type="hidden" name="id" value={id} />
          <button className="btn btn-inline btn-quiet" disabled={busy}>Cancel invitation</button>
        </form>
      </div>
      <InviteResult state={gone ?? sent} />
    </div>
  );
}
