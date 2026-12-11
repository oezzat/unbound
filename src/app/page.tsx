import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function LandingPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-8 px-6 py-16">
      <p className="text-primary text-sm font-semibold tracking-widest uppercase">UNBOUND</p>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Accomplish what you set your mind to.</h1>
      <p className="text-muted-foreground max-w-xl text-lg">
        UNBOUND turns your goals into a clear plan, prepares the work for you, tells you the next best thing to do, and
        confirms when you&apos;ve actually achieved it.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild size="lg">
          <Link href="/signup">Get started</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    </main>
  );
}
