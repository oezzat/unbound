"use client";

import { Button } from "@/components/ui/button";

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main role="alert" className="grid min-h-dvh place-items-center px-4 text-center">
      <div className="grid gap-4">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="text-muted-foreground text-sm">
          We couldn&apos;t load your workspace. {error.digest ? `Reference: ${error.digest}` : null}
        </p>
        <div>
          <Button onClick={() => retry()}>Try again</Button>
        </div>
      </div>
    </main>
  );
}
