"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

type State = { error?: string; done?: string } | undefined;
type Counted = (State & { n?: number }) | undefined;

const Pending = createContext(false);

/** A form that runs a server action and shows its result above the fields. */
export function HubForm({
  action, children, className = "form-grid", confirm, resetOnDone, onDone,
}: {
  action: (s: State, f: FormData) => Promise<State>;
  children: React.ReactNode;
  className?: string;
  confirm?: string;
  resetOnDone?: boolean;
  onDone?: () => void;
}) {
  const [state, formAction, pending] = useActionState(async (s: Counted, f: FormData): Promise<Counted> => {
    const r = await action(s, f);
    if (r?.done) onDone?.();
    return { ...r, n: (s?.n ?? 0) + (r?.done ? 1 : 0) };
  }, undefined);
  // On a long form the result sits above the fields, out of sight of the
  // button that was pressed: bring it into view when it changes.
  const msg = useRef<HTMLParagraphElement>(null);
  useEffect(() => { msg.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [state]);
  return (
    // The action runs from onSubmit rather than the form's action prop, so a
    // refused save keeps what the person typed (React would otherwise reset
    // the fields). resetOnDone still clears the form after a success.
    <form
      className={className}
      key={resetOnDone ? state?.n ?? 0 : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || (confirm && !window.confirm(confirm))) return;
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => formAction(data));
      }}
    >
      {state?.error && <p ref={msg} className="msg error wide" role="alert">{state.error}</p>}
      {state?.done && <p ref={msg} className="msg wide" role="status">{state.done}</p>}
      <Pending.Provider value={pending}>{children}</Pending.Provider>
    </form>
  );
}

export function Submit({ children, busy = "Saving…", quiet, disabled }: { children: React.ReactNode; busy?: string; quiet?: boolean; disabled?: boolean }) {
  const status = useFormStatus();
  const pending = useContext(Pending) || status.pending;
  return (
    <button className={`btn btn-inline${quiet ? " btn-quiet" : ""}`} type="submit" disabled={pending || disabled}>
      {pending ? busy : children}
    </button>
  );
}
