import { NextResponse, type NextRequest } from "next/server";
import { publicOrigin, SESSION_COOKIE, siteUrl } from "@/lib/auth/config";
import { cookieOptions } from "@/lib/auth/flow";

/** Signs out. POST from this site only, so nothing elsewhere can sign anyone out. */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== publicOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
  }
  const response = NextResponse.redirect(siteUrl(request, "/login?signedOut=1"), 303);
  response.cookies.set(SESSION_COOKIE, "", cookieOptions(request, 0));
  return response;
}
