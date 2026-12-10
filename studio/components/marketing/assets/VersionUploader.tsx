"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { finishVersionUpload, prepareAssetUpload } from "@/lib/marketing/asset-actions";
import { ASSET_ACCEPT, ASSET_TYPES_TEXT, fileProblem } from "@/lib/marketing/asset-rules";
import { putFile } from "./upload";

/** Upload a new version of an asset's file (the earlier ones are kept). */
export function VersionUploader({ assetId }: { assetId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<(() => void) | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ error?: string; done?: string }>({});

  async function upload() {
    const file = input.current?.files?.[0];
    if (!file) return setMsg({ error: "Choose the new file first." });
    const problem = fileProblem(file.name, file.size);
    if (problem) return setMsg({ error: problem });
    setBusy(true); setMsg({}); setPct(0);
    try {
      const t = await prepareAssetUpload(file.name, file.size, assetId);
      if (t.error || !t.path || !t.signedUrl || !t.contentType) throw new Error(t.error ?? "The upload couldn't start.");
      const put = putFile(t.signedUrl, file, t.contentType, (sent, total) => setPct(Math.round((sent / total) * 100)));
      abort.current = put.abort;
      await put.done;
      const r = await finishVersionUpload(assetId, t.path, file.name, file.size, note);
      if (r?.error) throw new Error(r.error);
      setMsg({ done: r?.done });
      setNote("");
      if (input.current) input.current.value = "";
      router.refresh();
    } catch (e) {
      setMsg({ error: (e as Error).message });
    } finally {
      abort.current = null;
      setBusy(false);
      setPct(null);
    }
  }

  return (
    <div className="form-grid">
      {msg.error && <p className="msg error wide" role="alert">{msg.error}</p>}
      {msg.done && <p className="msg wide" role="status">{msg.done}</p>}
      <label className="field wide"><span>New file ({ASSET_TYPES_TEXT}, up to 50 MB)</span>
        <input ref={input} type="file" accept={ASSET_ACCEPT} disabled={busy} />
      </label>
      <label className="field wide"><span>What changed (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} disabled={busy} placeholder="For example: color grade v2" /></label>
      {pct !== null && (
        <div className="wide">
          <div className="progress" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div style={{ width: `${pct}%` }} /></div>
          <p className="small" aria-live="polite">Uploading… {pct}%</p>
        </div>
      )}
      <div className="wide form-actions">
        <button className="btn btn-inline" type="button" onClick={upload} disabled={busy}>{busy ? "Uploading…" : "Upload new version"}</button>
        {busy && <button className="btn btn-inline btn-quiet" type="button" onClick={() => abort.current?.()}>Cancel</button>}
      </div>
    </div>
  );
}
