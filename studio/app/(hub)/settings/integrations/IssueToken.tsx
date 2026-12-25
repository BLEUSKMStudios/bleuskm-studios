"use client";

import { useActionState, useState } from "react";
import { issueToken } from "@/lib/integrations/actions";

/**
 * Makes a token and shows it once. It is never stored, so it can't be shown
 * again: this stays on the page after the second token, when no more can be made.
 */
export function IssueToken({ active }: { active: number }) {
  const [state, action, pending] = useActionState(issueToken, undefined);
  const [copied, setCopied] = useState(false);
  return (
    <form action={action} onSubmit={() => setCopied(false)}>
      {active >= 2 ? <p className="small">Two tokens are active. Revoke one to make another.</p> : <>
      <label className="field">
        <span>Lasts</span>
        <select name="days" defaultValue="30">
          <option value="30">30 days (pilot)</option>
          <option value="90">90 days</option>
        </select>
      </label>
      {active > 0 && <p className="small">The token in use now keeps working for up to 7 more days, so the dashboard can switch over.</p>}
      <button className="btn btn-inline" type="submit" disabled={pending}>{pending ? "Making…" : "Make a token"}</button>
      </>}
      {state?.error && <p className="msg error" role="alert">{state.error}</p>}
      {state?.token && (
        <div className="msg" role="status">
          <p><strong>Copy this token now. It won&apos;t be shown again.</strong></p>
          <p><code style={{ overflowWrap: "anywhere" }}>{state.token}</code></p>
          <button className="btn btn-inline btn-quiet" type="button" onClick={async () => { await navigator.clipboard.writeText(state.token!); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
          <p className="small">Put it in the dashboard&apos;s secret storage. Never paste it into a chat or an email.</p>
        </div>
      )}
    </form>
  );
}
