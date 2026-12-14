import { PageSkeleton } from "@/components/work/primitives";

export default function Loading() {
  return <PageSkeleton label="Loading conversations" rows={3} />;
}
