// The integration API's database connection. It signs in as
// rocky_dashboard_readonly, which holds no table privileges and can run one
// function. It never uses the Supabase server key.
import "server-only";
import postgres from "postgres";
import type { Reply } from "./rules.ts";

let sql: ReturnType<typeof postgres> | null = null;

export async function callApi(tokenHash: string | null, endpoint: string, params: object, requestId: string, address: string): Promise<Reply> {
  sql ??= postgres(process.env.INTEGRATION_DATABASE_URL!, {
    max: 2,
    idle_timeout: 20,
    connect_timeout: 5,
    prepare: false, // works through the Supabase transaction pooler
    ssl: process.env.INTEGRATION_DATABASE_SSL === "off" ? false : "require",
  });
  const rows = await sql`select integration_api.call(${tokenHash}, ${endpoint}, ${sql.json(params as never)}, ${requestId}, ${address}) as r`;
  return rows[0].r as Reply;
}
