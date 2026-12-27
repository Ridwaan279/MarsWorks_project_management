import { authSetup, publicOrigin } from "@/lib/auth/config";
import { clientProven } from "@/lib/ai/clients";
import { redeemCode, refresh } from "@/lib/ai/connection";
import { isOurResource, resourceAt } from "@/lib/ai/request";

/** Where a connected app swaps its code, then each refresh token, for keys. */
export async function POST(request: Request) {
  const setup = authSetup();
  if (setup.mode !== "on") return fail("temporarily_unavailable", "Sign-in is not set up.", 503);
  const form = new URLSearchParams(await request.text().catch(() => ""));
  const basic = basicCredentials(request.headers.get("authorization"));
  const clientId = basic?.id ?? form.get("client_id") ?? "";
  if (!clientId || !(await clientProven(clientId, basic?.secret ?? form.get("client_secret"), setup.secret))) {
    return fail("invalid_client", "Unknown client, or the wrong secret.", 401);
  }
  const origin = publicOrigin(request);
  if (!form.getAll("resource").every((r) => isOurResource(r, origin))) {
    return fail("invalid_target", `The resource here is ${resourceAt(origin)}.`);
  }
  const audience = resourceAt(origin);

  const grantType = form.get("grant_type");
  if (grantType === "authorization_code") {
    const [code, redirectUri, verifier] = ["code", "redirect_uri", "code_verifier"].map((name) => form.get(name));
    if (!code || !redirectUri || !verifier) return fail("invalid_request", "code, redirect_uri and code_verifier are required.");
    const tokens = await redeemCode({ code, clientId, redirectUri, verifier, audience }, setup.secret);
    return tokens ? Response.json(tokens, { headers }) : fail("invalid_grant", "That code has expired or was already used.");
  }
  if (grantType === "refresh_token") {
    const refreshToken = form.get("refresh_token");
    if (!refreshToken) return fail("invalid_request", "refresh_token is required.");
    const tokens = await refresh({ refreshToken, clientId, audience }, setup.secret);
    return tokens ? Response.json(tokens, { headers }) : fail("invalid_grant", "This connection has ended. Connect again.");
  }
  return fail("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

const headers = { "Cache-Control": "no-store" };

function fail(error: string, description: string, status = 400) {
  return Response.json({ error, error_description: description }, { status, headers });
}

function basicCredentials(header: string | null): { id: string; secret: string } | null {
  const encoded = header?.match(/^Basic ([A-Za-z0-9+/=]+)$/i)?.[1];
  if (!encoded) return null;
  try {
    const [id, secret] = atob(encoded).split(":", 2).map(decodeURIComponent);
    return id && secret ? { id, secret } : null;
  } catch {
    return null;
  }
}
