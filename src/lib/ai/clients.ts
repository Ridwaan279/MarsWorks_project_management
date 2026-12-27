/**
 * OAuth clients: how an AI app introduces itself before anyone signs in.
 *
 * Two ways, and nothing is stored for either. ChatGPT and Claude give the
 * address of a page describing them (a client ID metadata document), read
 * from their own site. Others, Gemini among them, register first and are
 * handed an id; that id carries its own signed description, so registering
 * -- which anyone can do without signing in -- never writes to the database.
 */
import { z } from "zod";
import { fingerprint, signToken, verifyToken, type TokenClaims } from "@/lib/auth/token";
import { appAt, comparable } from "./apps";

export const AUTH_METHODS = ["none", "client_secret_post", "client_secret_basic"] as const;
type AuthMethod = (typeof AUTH_METHODS)[number];

interface ClientClaims extends TokenClaims {
  use: "ai-client";
  name: string;
  /** Fingerprints of its addresses: Gemini's six in full would make an id
   *  over a thousand characters long. */
  redirects: string[];
  auth: AuthMethod;
}

export interface AiClient {
  id: string;
  /** What it calls itself. Shown only as a claim, never as fact. */
  name: string;
  /** Whether it is registered to send people back to this address. */
  allows: (redirectUri: string) => Promise<boolean>;
}

const TEN_YEARS = 10 * 365 * 86_400;
const cleanName = (name: string | undefined) =>
  (name ?? "").replace(/[^\p{L}\p{N} ._()-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40) || "Unnamed app";
const mark = async (uri: string, secret: string) => (await fingerprint(`redirect:${comparable(uri)}`, secret)).slice(0, 22);

const registration = z.object({
  redirect_uris: z.array(z.string().max(2000)).min(1).max(20),
  client_name: z.string().optional(),
  token_endpoint_auth_method: z.string().optional(),
});

export type Registered =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; error: "invalid_client_metadata" | "invalid_redirect_uri"; description: string };

/** Dynamic client registration (RFC 7591). */
export async function registerClient(input: unknown, secret: string): Promise<Registered> {
  const parsed = registration.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "invalid_client_metadata", description: "redirect_uris is required." };
  }
  const refused = parsed.data.redirect_uris.find((uri) => !appAt(uri));
  if (refused !== undefined) {
    console.warn("AI connection: registration refused for", refused.slice(0, 200));
    return {
      ok: false,
      error: "invalid_redirect_uri",
      description: "This site connects to Claude, ChatGPT, Gemini and apps on the person's own computer.",
    };
  }
  // The specification's default when an app does not say.
  const asked = parsed.data.token_endpoint_auth_method ?? "client_secret_basic";
  const auth = AUTH_METHODS.find((m) => m === asked);
  if (!auth) {
    return { ok: false, error: "invalid_client_metadata", description: `Use one of: ${AUTH_METHODS.join(", ")}.` };
  }
  const now = Math.floor(Date.now() / 1000);
  const name = cleanName(parsed.data.client_name);
  const id = await signToken<ClientClaims>(
    {
      use: "ai-client",
      name,
      redirects: [...new Set(await Promise.all(parsed.data.redirect_uris.map((uri) => mark(uri, secret))))],
      auth,
      exp: now + TEN_YEARS,
    },
    secret,
  );
  return {
    ok: true,
    body: {
      client_id: id,
      client_id_issued_at: now,
      ...(auth === "none" ? {} : { client_secret: await secretFor(id, secret), client_secret_expires_at: 0 }),
      client_name: name,
      redirect_uris: parsed.data.redirect_uris,
      token_endpoint_auth_method: auth,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  };
}

const secretFor = (clientId: string, secret: string) => fingerprint(`client-secret:${clientId}`, secret);

/** Same text? Compared through a keyed hash, so timing gives nothing away. */
async function same(a: string, b: string, secret: string): Promise<boolean> {
  return (await fingerprint(a, secret)) === (await fingerprint(b, secret));
}

/** Whether an app asking for a key is the client it says it is. */
export async function clientProven(id: string, given: string | null, secret: string): Promise<boolean> {
  if (documentUrl(id)) return true;
  const claims = await verifyToken<ClientClaims>(id, secret, "ai-client");
  if (!claims) return false;
  if (claims.auth === "none") return true;
  return given !== null && (await same(given, await secretFor(id, secret), secret));
}

/**
 * Only these sites' descriptions are read. It keeps to the apps we connect,
 * and means nobody can have the server fetch an address of their choosing.
 */
const DOCUMENT_HOSTS = new Set(["claude.ai", "claude.com", "chatgpt.com"]);
const DOCUMENT_BYTES = 64 * 1024;
const DOCUMENT_MINUTES = 60;

function documentUrl(id: string): URL | null {
  if (!id.startsWith("https://")) return null;
  try {
    const url = new URL(id);
    const plain = !url.port && !url.username && !url.password && !url.hash && url.pathname !== "/";
    return plain && DOCUMENT_HOSTS.has(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

const clientDocument = z.object({
  client_id: z.string(),
  client_name: z.string().optional(),
  redirect_uris: z.array(z.string()).min(1),
});
type ClientDocument = z.infer<typeof clientDocument>;
const documents = new Map<string, { until: number; document: ClientDocument }>();

async function readDocument(url: URL, id: string): Promise<ClientDocument | null> {
  const known = documents.get(id);
  if (known && known.until > Date.now()) return known.document;
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > DOCUMENT_BYTES) throw new Error("too large");
    const document = clientDocument.parse(JSON.parse(text));
    if (document.client_id !== id) throw new Error("describes a different client");
    if (documents.size > 50) documents.clear();
    documents.set(id, { until: Date.now() + DOCUMENT_MINUTES * 60_000, document });
    return document;
  } catch (error) {
    console.error("AI connection: could not read the app's description at", id.slice(0, 200), error);
    return null;
  }
}

/** The client with this id, or null if there is no such thing. */
export async function findClient(id: string, secret: string): Promise<AiClient | null> {
  const url = documentUrl(id);
  if (url) {
    const document = await readDocument(url, id);
    if (!document) return null;
    const listed = new Set(document.redirect_uris.map(comparable));
    return { id, name: cleanName(document.client_name), allows: async (uri) => listed.has(comparable(uri)) };
  }
  const claims = await verifyToken<ClientClaims>(id, secret, "ai-client");
  if (!claims) return null;
  return { id, name: claims.name, allows: async (uri) => claims.redirects.includes(await mark(uri, secret)) };
}
