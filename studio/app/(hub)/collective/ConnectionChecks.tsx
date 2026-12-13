"use client";

import { HubForm, Submit } from "@/components/hub/HubForm";
import { checkConnections } from "@/lib/collective/actions";

// Owner-only checks that work while the Collective is off. Neither can start a
// task or spend anything.
export function ConnectionChecks() {
  return (
    <div style={{ display: "grid", gap: 8, justifyItems: "start", margin: "8px 0" }}>
      <HubForm action={checkConnections} className="inline-form">
        <input type="hidden" name="check" value="db" />
        <Submit busy="Checking…" quiet>Check the database login</Submit>
      </HubForm>
      <HubForm action={checkConnections} className="inline-form">
        <input type="hidden" name="check" value="key" />
        <Submit busy="Checking…" quiet>Check the API key (no cost)</Submit>
      </HubForm>
    </div>
  );
}
