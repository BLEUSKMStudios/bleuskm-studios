"use client";

import { HubForm, Submit } from "@/components/hub/HubForm";
import { runNow } from "@/lib/collective/actions";

export function RunNow() {
  return (
    <HubForm action={async () => runNow()} className="inline-form">
      <Submit busy="Starting…" quiet>Run the queue now</Submit>
    </HubForm>
  );
}
