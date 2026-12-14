import type { Metadata } from "next";
import { InboxList } from "@/components/approvals/inbox";
import { PageHeader } from "@/components/work/primitives";
import { StateLegend } from "@/components/work/state";
import { loadInbox, loadTimezone } from "@/server/views/load";

export const metadata: Metadata = { title: "Decisions" };

export default async function ApprovalsPage() {
  const [inbox, tz] = await Promise.all([loadInbox(), loadTimezone()]);
  return (
    <div className="grid gap-8">
      <PageHeader title="Decisions">
        Changes UNBOUND wants to make, and work it finished for you to check. Nothing changes until you decide.
      </PageHeader>
      <InboxList inbox={inbox} tz={tz} idPrefix="page-" />
      <StateLegend className="border-t pt-6" />
    </div>
  );
}
