"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 48, textAlign: "center" }}>
        <h1>Something went wrong</h1>
        <p>{error.digest ? `Reference: ${error.digest}` : "Please try again."}</p>
        <button onClick={reset}>Try again</button>
      </body>
    </html>
  );
}
