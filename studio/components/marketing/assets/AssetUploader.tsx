"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { finishAssetUpload, prepareAssetUpload } from "@/lib/marketing/asset-actions";
import { ASSET_ACCEPT, ASSET_TYPES_TEXT, assetFileType, fileProblem, titleFromFile } from "@/lib/marketing/asset-rules";
import { formatBytes } from "@/lib/hub/script-files";
import { AssetFields, type AssetChoices } from "./AssetFields";
import { putFile } from "./upload";

type Item = {
  key: string; file: File; title: string; problem: string | null;
  state: "ready" | "uploading" | "saving" | "done" | "failed"; sent: number; error?: string; id?: string;
  preview?: string; // a local preview of an image, before and after upload
};

/** Upload one or more files. Each file becomes its own asset with the details below. */
export function AssetUploader({ ch }: { ch: AssetChoices }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const aborts = useRef(new Map<string, () => void>());
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error?: string; done?: string }>({});
  const [drag, setDrag] = useState(false);

  // Local image previews are freed when the page closes.
  const previews = useRef(new Set<string>());
  useEffect(() => () => { for (const u of previews.current) URL.revokeObjectURL(u); }, []);
  const previewOf = (file: File) => {
    if (assetFileType(file.name)?.media !== "image" || fileProblem(file.name, file.size)) return undefined;
    const u = URL.createObjectURL(file); previews.current.add(u); return u;
  };

  const patch = (key: string, p: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));

  function add(files: FileList | File[] | null) {
    if (!files) return;
    const next = [...files].map((file, n): Item => ({
      key: `${Date.now()}-${n}-${file.name}`, file, title: titleFromFile(file.name), problem: fileProblem(file.name, file.size), state: "ready", sent: 0, preview: previewOf(file),
    }));
    setItems((list) => [...list.filter((i) => i.state !== "done"), ...next].slice(0, 25));
    setMsg({});
    if (picker.current) picker.current.value = "";
  }

  // A single kind of file picks the media type for the person.
  const kinds = new Set(items.filter((i) => !i.problem).map((i) => assetFileType(i.file.name)?.media));
  const media = kinds.size === 1 ? [...kinds][0] : undefined;

  async function uploadOne(item: Item, details: [string, string][]): Promise<boolean> {
    patch(item.key, { state: "uploading", sent: 0, error: undefined });
    try {
      const t = await prepareAssetUpload(item.file.name, item.file.size);
      if (t.error || !t.assetId || !t.path || !t.signedUrl || !t.contentType) throw new Error(t.error ?? "The upload couldn't start.");
      const put = putFile(t.signedUrl, item.file, t.contentType, (sent) => patch(item.key, { sent }));
      aborts.current.set(item.key, put.abort);
      await put.done;
      aborts.current.delete(item.key);
      patch(item.key, { state: "saving", sent: item.file.size });
      const r = await finishAssetUpload(t.assetId, t.path, item.file.name, item.file.size, details, item.title);
      if (r?.error) throw new Error(r.error);
      patch(item.key, { state: "done", id: r?.id });
      return true;
    } catch (e) {
      aborts.current.delete(item.key);
      patch(item.key, { state: "failed", error: (e as Error).message });
      return false;
    }
  }

  async function start(only?: Item) {
    if (!form.current) return;
    const queue = only ? [only] : items.filter((i) => !i.problem && (i.state === "ready" || i.state === "failed"));
    if (queue.length === 0) { setMsg({ error: items.length ? "None of the chosen files can be uploaded. Remove them or choose others." : "Step 1: choose files to upload first." }); return; }
    // Say plainly what's missing instead of relying on the browser's bubble far down the page.
    if (!form.current.querySelector('input[name="provenance"]:checked')) {
      setMsg({ error: "Step 2: choose what it is (portfolio, behind the scenes, concept, AI mockup or reference), then press Upload." });
      form.current.querySelector("fieldset.provenance-pick")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!form.current.reportValidity()) return;
    if (queue.some((i) => !i.title.trim())) { setMsg({ error: "Every file needs a title." }); return; }
    const details = [...new FormData(form.current).entries()].filter((e): e is [string, string] => typeof e[1] === "string");
    setBusy(true); setMsg({});
    let ok = 0;
    for (const item of queue) if (await uploadOne(item, details)) ok += 1; // one at a time: steadier on phones
    setBusy(false);
    const failed = queue.length - ok;
    setMsg(failed ? { error: `${ok} of ${queue.length} uploaded. ${failed === 1 ? "One file" : `${failed} files`} failed; see the list and try again.` } : { done: `${ok === 1 ? "The file is" : `All ${ok} files are`} saved in the library.` });
    if (ok) router.refresh();
  }

  const pct = (i: Item) => (i.file.size ? Math.min(100, Math.round((i.sent / i.file.size) * 100)) : 0);
  const waiting = items.filter((i) => !i.problem && (i.state === "ready" || i.state === "failed")).length;
  const doneIds = items.filter((i) => i.state === "done" && i.id).map((i) => i.id!);

  return (
    <form ref={form} className="form-grid" noValidate onSubmit={(e) => { e.preventDefault(); void start(); }}>
      <div
        className={`drop-zone wide${drag ? " is-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
      >
        <p className="step-title"><span className="step-n">1</span> Choose files</p>
        <p><strong>Drop files here</strong> or</p>
        <label className="btn btn-inline btn-quiet">
          Choose files
          <input ref={picker} type="file" multiple accept={ASSET_ACCEPT} className="visually-hidden" disabled={busy} onChange={(e) => add(e.target.files)} />
        </label>
        <p className="small">{ASSET_TYPES_TEXT}. Up to 50 MB each and 25 at a time. Bigger video: put it in Google Drive and use <strong>Add a link</strong>.</p>
      </div>

      {items.length > 0 && (
        <ul className="upload-list wide" aria-label="Files to upload">
          {items.map((i) => (
            <li key={i.key} className={`upload-item is-${i.state}${i.problem ? " is-bad" : ""}`}>
              <div className="upload-item-row">
              {i.preview ? <img className="upload-thumb" src={i.preview} alt="" /> : <span className="upload-thumb is-icon" aria-hidden="true">{(assetFileType(i.file.name)?.ext ?? "file").toUpperCase()}</span>}
              <div className="upload-item-main">
              <div className="upload-item-head">
                <label className="field">
                  <span>Title for {i.file.name} <span className="small">({formatBytes(i.file.size)})</span></span>
                  <input value={i.title} maxLength={200} disabled={busy || i.state === "done" || !!i.problem} onChange={(e) => patch(i.key, { title: e.target.value })} />
                </label>
                <div className="upload-item-actions">
                  {i.state === "uploading" && <button type="button" className="btn btn-inline btn-quiet" onClick={() => aborts.current.get(i.key)?.()}>Cancel</button>}
                  {i.state === "failed" && !busy && <button type="button" className="btn btn-inline btn-quiet" onClick={() => void start(i)}>Try again</button>}
                  {(i.state === "ready" || i.state === "failed") && !busy && <button type="button" className="btn btn-inline btn-quiet" onClick={() => setItems((l) => l.filter((x) => x.key !== i.key))}>Remove</button>}
                  {i.state === "done" && i.id && <Link className="link" href={`/marketing/assets/${i.id}`}>Open</Link>}
                </div>
              </div>
              {i.problem ? <p className="msg error" role="alert">{i.problem}</p> : (
                <>
                  <div className="progress" role="progressbar" aria-label={`Upload progress for ${i.file.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct(i)}>
                    <div style={{ width: `${i.state === "ready" ? 0 : pct(i)}%` }} />
                  </div>
                  <p className="small" aria-live="polite">
                    {i.state === "ready" && "Not uploaded yet: fill in step 2, then press Upload."}
                    {i.state === "uploading" && `Uploading… ${pct(i)}%`}
                    {i.state === "saving" && "Saving the details…"}
                    {i.state === "done" && <>Saved in the library. {i.id && <Link className="link" href={`/marketing/assets/${i.id}`}>Open it</Link>}</>}
                    {i.state === "failed" && <span className="error-text">{i.error}</span>}
                  </p>
                </>
              )}
              </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="wide step-title"><span className="step-n">2</span> Describe {items.length > 1 ? "them (the same details apply to every file)" : "it"}</p>
      <AssetFields ch={ch} withTitle={false} media={media} collapse />

      <div className="wide upload-bar" role="region" aria-label="Upload">
        {msg.error && <p className="msg error" role="alert">{msg.error}</p>}
        {msg.done && <p className="msg" role="status">{msg.done} {doneIds.length === 1 ? <Link className="link" href={`/marketing/assets/${doneIds[0]}`}>Open it</Link> : <Link className="link" href="/marketing/assets">See the library</Link>}</p>}
        <div className="form-actions">
          <span className="step-n" aria-hidden="true">3</span>
          <button className="btn btn-inline" type="submit" disabled={busy}>
            {busy ? "Uploading… keep this page open" : waiting > 1 ? `Upload ${waiting} files` : "Upload"}
          </button>
          <span className="small">{items.length === 0 ? "Choose files first." : waiting === 0 ? "Nothing waiting to upload." : `${waiting === 1 ? "1 file" : `${waiting} files`} waiting. Files are private: only you can open them.`}</span>
        </div>
      </div>
    </form>
  );
}
