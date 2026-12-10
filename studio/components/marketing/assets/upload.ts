// Sends a file to a one-time upload address with progress. The browser talks
// to Supabase Storage directly (the file never passes through the hub's
// server), the same signed-upload endpoint supabase-js uses, with
// XMLHttpRequest so the bar can move.

export type Progress = (sent: number, total: number) => void;

export function putFile(signedUrl: string, file: File, contentType: string, onProgress: Progress): { done: Promise<void>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const done = new Promise<void>((resolve, reject) => {
    xhr.open("PUT", signedUrl);
    xhr.setRequestHeader("content-type", contentType);
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded, e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else if (xhr.status === 413) reject(new Error("The file is too large for storage. Use a Google Drive link instead."));
      else reject(new Error("The upload was refused. Try again."));
    };
    xhr.onerror = () => reject(new Error("The upload was interrupted. Check your connection and try again."));
    xhr.onabort = () => reject(new Error("Cancelled."));
    xhr.send(file);
  });
  return { done, abort: () => xhr.abort() };
}
