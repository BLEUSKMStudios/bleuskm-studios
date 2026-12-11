import Link from "next/link";
import { requireOwner } from "@/lib/auth/session";

// Agent HQ: the BLEUSKM Collective. The director only (each page and the
// database check again).
export default async function CollectiveLayout({ children }: { children: React.ReactNode }) {
  await requireOwner();
  return (
    <>
      <nav className="subtabs" aria-label="Agent HQ">
        <Link href="/collective">Today</Link>
        <Link href="/collective/inbox">Approval Inbox</Link>
        <Link href="/collective/agents">Agents & limits</Link>
        <Link href="/collective/library">Reference library</Link>
      </nav>
      {children}
    </>
  );
}
