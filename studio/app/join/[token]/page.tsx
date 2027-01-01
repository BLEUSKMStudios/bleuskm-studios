import { AuthCard } from "@/components/AuthCard";
import { inviteByToken } from "@/lib/auth/join";
import { firstName } from "@/lib/hub/templates";
import { messagesOnly } from "@/lib/hub/roles";
import { JoinForm } from "./JoinForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join · BLEUSKM Studio OS", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

// A personal, one-time invitation. Opening it changes nothing (email scanners
// open links too); the account is made when the person saves a password.
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await inviteByToken(token);
  if (!invite) {
    return (
      <AuthCard title="This invitation isn't open" lead="It may have expired, been replaced by a newer one, or already been used.">
        <p className="small">Ask the person who invited you for a new link. Already joined? <a className="link" href="/login">Sign in</a>.</p>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title={`Welcome, ${firstName(invite.full_name)}`}
      lead={messagesOnly(invite.hub_role) ? "Choose a password to join the BLEUSKM Studios network." : "Choose a password to open BLEUSKM Studio OS."}
    >
      <JoinForm token={token} email={invite.email} />
    </AuthCard>
  );
}
