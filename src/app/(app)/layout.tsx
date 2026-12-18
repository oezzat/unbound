import { requireUser } from "@/server/auth/session";
import { isPreviewMode } from "@/server/views/preview";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  if (!isPreviewMode()) await requireUser();
  return children;
}
