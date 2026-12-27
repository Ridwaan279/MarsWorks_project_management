/**
 * An AI app asking to connect, between arriving and the person deciding.
 *
 * Checked once on arrival, then carried in a short-lived signed cookie rather
 * than the address: apps send long values, and signing in with Google comes
 * in between. See /connect/authorize, /connect/allow and /api/connect/decide.
 */
import { fingerprint, signToken, verifyToken, type TokenClaims } from "@/lib/auth/token";
import { appAt } from "./apps";
import { findClient } from "./clients";
import { MCP_PATH } from "./connection";

export const REQUEST_COOKIE = "mw_connect";
export const REQUEST_MINUTES = 15;
/** Browsers drop a cookie over 4096 bytes, name and settings included. */
const COOKIE_LIMIT = 3800;

export interface RequestClaims extends TokenClaims {
  use: "ai-request";
  client: string;
  /** What the app calls itself. */
  claims: string;
  redirect: string;
  challenge: string;
  state: string | null;
}

export type Checked =
  /** Not known to be a real app: say so here, and send nobody anywhere. */
  | { kind: "problem"; problem: "client" | "address" }
  /** A real app asking wrongly: tell the app. */
  | { kind: "back"; to: URL }
  | { kind: "ask"; cookie: string };

/** What this site is called as an OAuth server and as an MCP server. */
export const resourceAt = (origin: string) => `${origin}${MCP_PATH}`;

/** Whether an app is asking about this site. Leaving it out means this one:
 *  there is nothing else here to ask for. */
export function isOurResource(resource: string | null, origin: string): boolean {
  return !resource || resource.replace(/\/$/, "") === resourceAt(origin);
}

/** An address to send someone back to, with the answer on it. */
export function answer(redirect: string, state: string | null, origin: string, values: Record<string, string>): URL {
  const url = new URL(redirect);
  for (const [name, value] of Object.entries(values)) url.searchParams.set(name, value);
  if (state !== null) url.searchParams.set("state", state);
  // Which server answered (RFC 9207), so an app cannot mix two up.
  url.searchParams.set("iss", origin);
  return url;
}

export async function checkRequest(params: URLSearchParams, origin: string, secret: string): Promise<Checked> {
  const clientId = params.get("client_id") ?? "";
  const redirect = params.get("redirect_uri") ?? "";
  const client = clientId ? await findClient(clientId, secret) : null;
  if (!client) return { kind: "problem", problem: "client" };
  if (!appAt(redirect) || !(await client.allows(redirect))) return { kind: "problem", problem: "address" };

  const state = params.get("state");
  const back = (error: string, description: string): Checked => ({
    kind: "back",
    to: answer(redirect, state, origin, { error, error_description: description }),
  });
  if (params.get("response_type") !== "code") return back("unsupported_response_type", "Only the code flow is supported.");
  const challenge = params.get("code_challenge") ?? "";
  if (params.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
    return back("invalid_request", "PKCE with S256 is required.");
  }
  if (!params.getAll("resource").every((r) => isOurResource(r, origin))) {
    return back("invalid_target", `The resource here is ${resourceAt(origin)}.`);
  }

  const cookie = await signToken<RequestClaims>(
    {
      use: "ai-request",
      client: clientId,
      claims: client.name,
      redirect,
      challenge,
      state,
      exp: Math.floor(Date.now() / 1000) + REQUEST_MINUTES * 60,
    },
    secret,
  );
  if (cookie.length > COOKIE_LIMIT) return back("invalid_request", "The request is too long.");
  return { kind: "ask", cookie };
}

export function readRequest(cookie: string | undefined, secret: string): Promise<RequestClaims | null> {
  return verifyToken<RequestClaims>(cookie, secret, "ai-request");
}

/** Ties the Allow button to the request shown beside it, in case another
 *  arrives in the same browser before it is pressed. */
export function requestSeal(cookie: string, secret: string): Promise<string> {
  return fingerprint(`request:${cookie}`, secret);
}
