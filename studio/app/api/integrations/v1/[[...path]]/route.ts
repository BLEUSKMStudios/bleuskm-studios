import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { publicBase } from "@/lib/hub/links";
import { callApi } from "@/lib/integrations/db";
import { addressHash, apiBlockReason, bearerHash, type Endpoint, ENDPOINTS, ERRORS, type ErrorCode, readParams, SCHEMA_VERSION, successBody } from "@/lib/integrations/rules";

// Read-only API for Rocky's dashboard: GET /health, /summary, /tasks,
// /submissions, /inquiries and /projects. Contract:
// docs/integrations-v1.openapi.yaml. Every request presents its own token,
// checked inside the database. No cookies, no cross-site browser access,
// nothing cached, and no other method.
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", Vary: "Authorization" };

function refuse(code: ErrorCode, requestId: string, extra: Record<string, string> = {}) {
  const [status, message] = ERRORS[code];
  return NextResponse.json({ schema_version: SCHEMA_VERSION, request_id: requestId, error: { code, message } }, { status, headers: { ...HEADERS, "X-Request-Id": requestId, ...extra } });
}

export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const id = randomUUID();
  if (apiBlockReason()) return refuse("not_found", id);
  const { path = [] } = await params;
  const endpoint = path[0] as Endpoint;
  if (path.length !== 1 || !(ENDPOINTS as readonly string[]).includes(endpoint)) return refuse("not_found", id);

  const p = readParams(endpoint, new URL(request.url).searchParams);
  const address = addressHash(request.headers.get("x-forwarded-for"), process.env.INTEGRATION_DATABASE_URL!);
  try {
    // A bad filter still goes through the token check first ("limit": "bad"
    // is refused by the database only after it).
    const r = await callApi(bearerHash(request.headers.get("authorization")), endpoint, p ?? { limit: "bad" }, id, address);
    if (!r.ok) {
      return refuse(r.code in ERRORS ? r.code : "unavailable", id, {
        ...(r.retry_after ? { "Retry-After": String(r.retry_after) } : {}),
        ...(r.code === "unauthorized" ? { "WWW-Authenticate": "Bearer" } : {}),
      });
    }
    if (!p) return refuse("bad_request", id);
    return NextResponse.json(successBody(endpoint, p, r, id, publicBase(process.env)), { headers: { ...HEADERS, "X-Request-Id": id } });
  } catch (e) {
    // The error code only: a message could name the database.
    console.error(`[integrations] ${endpoint} ${id} failed: ${(e as { code?: string }).code ?? "error"}`);
    return refuse("unavailable", id, { "Retry-After": "60" });
  }
}

async function readOnly() {
  const id = randomUUID();
  return apiBlockReason() ? refuse("not_found", id) : refuse("method_not_allowed", id, { Allow: "GET" });
}
export { readOnly as POST, readOnly as PUT, readOnly as PATCH, readOnly as DELETE, readOnly as HEAD, readOnly as OPTIONS };
