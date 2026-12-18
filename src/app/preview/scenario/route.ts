import { NextResponse, type NextRequest } from "next/server";
import { isPreviewMode } from "@/server/views/preview";
import { PREVIEW_COOKIE, PREVIEW_SCENARIOS } from "@/server/views/preview-scenario";

/** Local preview only: switch the sample data between full, empty and failing. */
export function GET(request: NextRequest) {
  if (!isPreviewMode()) return new NextResponse(null, { status: 404 });
  const s = request.nextUrl.searchParams.get("s");
  const scenario = PREVIEW_SCENARIOS.find((x) => x === s) ?? "sample";
  const back = request.nextUrl.searchParams.get("back");
  const to = back && back.startsWith("/") && !back.startsWith("//") ? back : "/today";
  const res = NextResponse.redirect(new URL(to, request.url));
  res.cookies.set(PREVIEW_COOKIE, scenario, { path: "/", sameSite: "lax", httpOnly: true });
  return res;
}
