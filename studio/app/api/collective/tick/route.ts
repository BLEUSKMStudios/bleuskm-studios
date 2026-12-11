import { NextResponse } from "next/server";

import { bearerMatches } from "@/lib/collective/guard";
import { runTick } from "@/lib/collective/worker";

// The Collective's worker pass. Vercel Cron calls it once a day with
// "Authorization: Bearer <CRON_SECRET>"; nothing else can start it from
// outside. It returns counts only, never proposal content.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  try {
    const r = await runTick();
    if (!r.ok) return NextResponse.json({ ok: false, blocked: r.blocked }, { status: 503 });
    return NextResponse.json({
      ok: true,
      ran: r.ran.length,
      outcomes: r.ran.map((x) => x.outcome),
      cost_usd: Math.round(r.ran.reduce((s, x) => s + x.costUsd, 0) * 1e6) / 1e6,
    });
  } catch (e) {
    console.error(`[collective] tick failed: ${(e as Error).message}`);
    return NextResponse.json({ ok: false, error: "tick_failed" }, { status: 502 });
  }
}
