import Link from "next/link";
import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { AuthCard } from "@/components/auth/auth-card";
import { SignInForm } from "@/components/auth/forms";
import { safeNextPath } from "@/lib/routes";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, { text: string; variant: "success" | "destructive" }> = {
  signed_out: { text: "You've been signed out.", variant: "success" },
  link_invalid: { text: "That link is invalid or has expired. Try again.", variant: "destructive" },
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? safeNextPath(sp.next) : undefined;
  const notice = sp.signed_out ? NOTICES.signed_out : sp.error === "link_invalid" ? NOTICES.link_invalid : null;
  return (
    <AuthCard
      title="Welcome back"
      description="Sign in to pick up where you left off."
      footer={
        <>
          New to UNBOUND?{" "}
          <Link href="/signup" className="text-foreground underline underline-offset-4">
            Create an account
          </Link>
        </>
      }
    >
      {notice ? (
        <Alert variant={notice.variant} className="mb-4">
          {notice.text}
        </Alert>
      ) : null}
      <SignInForm next={next} />
    </AuthCard>
  );
}
