import { NextResponse, type NextRequest } from "next/server";
import { loadSession, requireSignedIn } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/sections";
import { isPicture } from "@/lib/chat/rules";

export const dynamic = "force-dynamic";

/**
 * A file sent in a message. Files are private: only someone in the
 * conversation (Row Level Security) gets a one-minute link. Pictures, PDFs,
 * audio and video open in the browser; everything else downloads.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await requireSignedIn();
  const { id } = await params;
  const notFound = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!isUuid(id)) return notFound();
  const { supabase } = await loadSession();
  const { data: f } = await supabase.from("chat_attachments").select("bucket, path, file_name, mime_type").eq("id", id).maybeSingle();
  const admin = createAdminClient();
  if (!f || !admin) return notFound();
  const mime = (f.mime_type as string | null) ?? "";
  const opens = req.nextUrl.searchParams.get("download") !== "1" && (isPicture(mime) || mime === "application/pdf" || /^(audio|video)\//.test(mime));
  const { data } = await admin.storage.from(f.bucket as string).createSignedUrl(f.path as string, 60, opens ? undefined : { download: f.file_name as string });
  if (!data?.signedUrl) return notFound();
  return NextResponse.redirect(data.signedUrl, { status: 303, headers: { "Cache-Control": "private, max-age=45", "Referrer-Policy": "no-referrer" } });
}
