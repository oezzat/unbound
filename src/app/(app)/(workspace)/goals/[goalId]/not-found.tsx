import { Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/work/primitives";
import Link from "next/link";

export default function GoalNotFound() {
  return (
    <EmptyState
      icon={Target}
      title="We couldn’t find that goal"
      action={
        <Button asChild variant="outline">
          <Link href="/goals">See all goals</Link>
        </Button>
      }
    >
      It may have been removed, or the link is incomplete.
    </EmptyState>
  );
}
