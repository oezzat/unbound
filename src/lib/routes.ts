/** Route access rules shared by the proxy and server code. */
export const PUBLIC_ROUTES = ["/", "/login", "/signup", "/forgot-password"] as const;
export const AUTH_FLOW_PREFIXES = ["/auth/"] as const; // confirm, callback, reset
export const ONBOARDING_ROUTE = "/onboarding";
export const HOME_ROUTE = "/today";

export function isPublicPath(pathname: string): boolean {
  return (
    (PUBLIC_ROUTES as readonly string[]).includes(pathname) ||
    AUTH_FLOW_PREFIXES.some((p) => pathname.startsWith(p))
  );
}

/** Only allow same-origin relative paths as post-login redirects (no open redirects). */
export function safeNextPath(next: string | null | undefined, fallback: string = HOME_ROUTE): string {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  try {
    const url = new URL(next, "http://local.invalid");
    if (url.origin !== "http://local.invalid") return fallback;
    return url.pathname + url.search;
  } catch {
    return fallback;
  }
}
