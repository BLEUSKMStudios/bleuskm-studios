"use client";

import { useActionState } from "react";
import { acceptInvitation } from "@/lib/auth/join-actions";
import { SubmitButton } from "@/components/SubmitButton";

export function JoinForm({ token, email }: { token: string; email: string }) {
  const [state, action] = useActionState(acceptInvitation, undefined);
  return (
    <form action={action}>
      {state?.error && <p className="msg error" role="alert">{state.error}</p>}
      <input type="hidden" name="token" value={token} />
      <label className="field"><span>Your email (for signing in)</span><input type="email" value={email} autoComplete="username" readOnly /></label>
      <label className="field"><span>Password (at least 12 characters)</span><input name="password" type="password" autoComplete="new-password" minLength={12} required /></label>
      <label className="field"><span>Type it again</span><input name="confirm" type="password" autoComplete="new-password" minLength={12} required /></label>
      <SubmitButton busy="Joining…">Join</SubmitButton>
    </form>
  );
}
