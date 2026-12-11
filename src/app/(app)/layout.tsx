import { AppShell } from "@/components/shell/app-shell";
import { requireUser } from "@/server/auth/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  return <AppShell userLabel={user.email ?? "Signed in"}>{children}</AppShell>;
}
