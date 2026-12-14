/**
 * Local preview mode: renders every screen with sample data and no sign-in, so the
 * interface can be reviewed without a database. It is on only when all of these hold:
 * UNBOUND_PREVIEW=1, APP_ENV is development or test, and the app runs under `next dev`.
 * Production builds can never enter it. Writes are refused in preview mode.
 *
 * No "server-only" import: the proxy reads this too.
 */
export function isPreviewMode(env: Record<string, string | undefined> = process.env): boolean {
  const appEnv = env.APP_ENV ?? "development";
  return env.UNBOUND_PREVIEW === "1" && (appEnv === "development" || appEnv === "test") && env.NODE_ENV === "development";
}
