import { InboxList, inboxCount } from "@/components/approvals/inbox";
import { AppShell } from "@/components/shell/app-shell";
import { PreviewBanner } from "@/components/shell/preview-banner";
import { loadShell } from "@/server/views/load";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const shell = await loadShell();
  return (
    <AppShell
      userLabel={shell.userLabel}
      inboxCount={inboxCount(shell.inbox)}
      inbox={<InboxList inbox={shell.inbox} tz={shell.timezone} compact idPrefix="rail-" failed={shell.inboxFailed} />}
      inboxSheet={<InboxList inbox={shell.inbox} tz={shell.timezone} compact idPrefix="sheet-" failed={shell.inboxFailed} />}
      banner={shell.preview ? <PreviewBanner /> : null}
    >
      {children}
    </AppShell>
  );
}
