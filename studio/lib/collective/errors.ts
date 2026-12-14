// BLEUSKM Collective: what to do when a call fails. Pure code (unit-tested).

export type ErrorClass = "transient" | "invalid_output" | "refusal" | "budget" | "permission" | "config" | "internal";

/** An error from the model API (status is the HTTP status, if any). */
export class ModelError extends Error {
  status: number | null;
  constructor(message: string, status: number | null) {
    super(message);
    this.name = "ModelError";
    this.status = status;
  }
}

/** Sort a failure into a class that decides retry or stop. */
export function classify(err: unknown): ErrorClass {
  const status = typeof err === "object" && err !== null && "status" in err ? Number((err as { status: unknown }).status) : NaN;
  if (status === 429 || status === 408 || status === 409 || status === 529 || (status >= 500 && status < 600)) return "transient";
  if (status === 401 || status === 403 || status === 404) return "config";
  if (status === 400 || status === 413 || status === 422) return "config";
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  if (/timeout|timed out|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket|network|fetch failed|APIConnection/i.test(msg)) return "transient";
  return "internal";
}

/** Retry only what may succeed next time. */
export const retryable = (c: ErrorClass) => c === "transient" || c === "invalid_output";

/** Backoff before the next attempt: about 1, 5 and 25 minutes, with jitter. */
export function backoffSeconds(attempt: number, random: () => number = Math.random): number {
  const base = 60 * 5 ** Math.max(0, Math.min(attempt - 1, 3));
  return Math.round(base * (0.8 + random() * 0.4));
}

/** A short message for the task page (never the raw API body, which may echo the prompt). */
export function describe(c: ErrorClass, err?: unknown): string {
  const status = typeof err === "object" && err !== null && "status" in err ? ` (HTTP ${(err as { status: unknown }).status})` : "";
  switch (c) {
    case "transient":
      return `The AI service was busy or unreachable${status}. It will try again.`;
    case "config": {
      // A 400 names the exact problem (an unsupported parameter, a bad schema);
      // a 401/403/404 means the key, the workspace or the model id.
      const reason = err instanceof ModelError && err.message ? ` The service said: ${err.message.slice(0, 200)}` : "";
      return `The AI service refused the request${status}.${reason || " Check the API key and model settings."}`;
    }
    case "refusal":
      return "The model declined this request.";
    case "invalid_output":
      return "The answer didn't match the required format.";
    case "budget":
      return "Paused: a spending limit would be passed.";
    case "permission":
      return "Refused by the database permission check.";
    default:
      return "Something went wrong inside the worker.";
  }
}
