import { NextResponse, type NextRequest } from "next/server";
import { authSetup, publicOrigin, siteUrl } from "@/lib/auth/config";
import { cookieOptions } from "@/lib/auth/flow";
import { currentViewer } from "@/lib/auth/session";
import { appAt } from "@/lib/ai/apps";
import { grant } from "@/lib/ai/connection";
import { answer, readRequest, REQUEST_COOKIE, requestSeal } from "@/lib/ai/request";

/** Allow or Cancel, from /connect/allow. */
export async function POST(request: NextRequest) {
  const setup = authSetup();
  const page = (path: string) => NextResponse.redirect(siteUrl(request, path), 303);
  if (setup.mode !== "on") return page("/connect/allow?problem=setup");
  const cookie = request.cookies.get(REQUEST_COOKIE)?.value;
  const asked = await readRequest(cookie, setup.secret);
  const app = asked ? appAt(asked.redirect) : null;
  if (!cookie || !asked || !app) return page("/connect/allow?problem=expired");
  const form = await request.formData().catch(() => null);
  // Not the request that was on screen: show the one that is waiting now.
  if (form?.get("request") !== (await requestSeal(cookie, setup.secret))) return page("/connect/allow");
  const { member } = await currentViewer();
  if (!member?.email) return page("/connect/allow");

  const origin = publicOrigin(request);
  const result: Record<string, string> =
    form.get("decision") === "allow"
      ? {
          code: await grant(
            {
              memberId: member.id,
              app: app.local ? asked.claims : app.name,
              clientId: asked.client,
              challenge: asked.challenge,
              redirectUri: asked.redirect,
            },
            setup.secret,
          ),
        }
      : { error: "access_denied", error_description: "The person chose not to connect." };
  const response = NextResponse.redirect(answer(asked.redirect, asked.state, origin, result), 303);
  response.cookies.set(REQUEST_COOKIE, "", cookieOptions(request, 0));
  return response;
}
