import { NextResponse, type NextRequest } from "next/server";
import { authSetup, publicOrigin, siteUrl } from "@/lib/auth/config";
import { cookieOptions } from "@/lib/auth/flow";
import { checkRequest, REQUEST_COOKIE, REQUEST_MINUTES } from "@/lib/ai/request";

/** Where an AI app sends someone to connect it. Checks the app, then asks. */
export async function GET(request: NextRequest) {
  const setup = authSetup();
  if (setup.mode !== "on") return NextResponse.redirect(siteUrl(request, "/connect/allow?problem=setup"));
  const checked = await checkRequest(request.nextUrl.searchParams, publicOrigin(request), setup.secret);
  if (checked.kind === "back") return NextResponse.redirect(checked.to);
  if (checked.kind === "problem") {
    return NextResponse.redirect(siteUrl(request, `/connect/allow?problem=${checked.problem}`));
  }
  const response = NextResponse.redirect(siteUrl(request, "/connect/allow"));
  response.cookies.set(REQUEST_COOKIE, checked.cookie, cookieOptions(request, REQUEST_MINUTES * 60));
  return response;
}
