import { ListTodo } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/work/primitives";
import Link from "next/link";

export default function TaskNotFound() {
  return (
    <EmptyState
      icon={ListTodo}
      title="We couldn’t find that task"
      action={
        <Button asChild variant="outline">
          <Link href="/today">Back to Today</Link>
        </Button>
      }
    >
      It may have been removed, or the link is incomplete.
    </EmptyState>
  );
}
