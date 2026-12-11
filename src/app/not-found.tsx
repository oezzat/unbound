import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-4 text-center">
      <div className="grid gap-3">
        <h1 className="text-2xl font-semibold">Page not found</h1>
        <Link href="/today" className="text-primary underline underline-offset-4">
          Go to Today
        </Link>
      </div>
    </main>
  );
}
