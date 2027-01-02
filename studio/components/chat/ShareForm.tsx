"use client";

import { useActionState } from "react";
import { shareToChannel } from "@/lib/chat/share-actions";

export function ShareForm({ table, id, text, ack, channels }: { table: string; id: string; text: string; ack: boolean; channels: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(shareToChannel, undefined);
  return (
    <form action={action}>
      <input type="hidden" name="table" value={table} /><input type="hidden" name="id" value={id} />
      <label className="field"><span>Channel</span>
        <select name="channel" required defaultValue={channels.length === 1 ? channels[0].id : ""}>
          {channels.length > 1 && <option value="">Choose a channel</option>}
          {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label className="field"><span>Message</span><textarea name="body" rows={3} maxLength={8000} required defaultValue={text} /></label>
      <label className="check"><input type="checkbox" name="ack" defaultChecked={ack} /> Ask everyone to confirm</label>
      <label className="check"><input type="checkbox" name="urgent" /> Mark as urgent</label>
      <div className="row-actions"><button className="btn btn-inline" type="submit" disabled={pending}>{pending ? "Posting…" : "Post"}</button></div>
      {state?.error && <p className="msg error" role="alert">{state.error}</p>}
      {state?.done && <p className="msg" role="status">{state.done}</p>}
    </form>
  );
}
