import { afterEach, describe, expect, it, vi } from "vitest";
import { appAt } from "./apps";
import { clientProven, findClient, registerClient } from "./clients";

const secret = "ai-client-test-secret-that-is-at-least-32-chars";
const gemini = ["", "-sandbox", "-test"].flatMap((s) =>
  ["r", "a"].map((p) => `https://oauth-redirect${s}.googleusercontent.com/${p}/user_bound_custom-mcp-123456-marsworks`),
);
afterEach(() => vi.unstubAllGlobals());

async function register(body: Record<string, unknown>) {
  const result = await registerClient(body, secret);
  if (!result.ok) throw new Error(result.error);
  return result.body as { client_id: string; client_secret?: string };
}

describe("which apps may connect", () => {
  it("knows each app by its own address", () => {
    expect(appAt("https://claude.ai/api/mcp/auth_callback")?.name).toBe("Claude");
    expect(appAt("https://chatgpt.com/connector_platform_oauth_redirect")?.name).toBe("ChatGPT");
    expect(appAt("https://chatgpt.com/connector/oauth/AbC_1-2")?.name).toBe("ChatGPT");
    for (const uri of gemini) expect(appAt(uri)?.name).toBe("Gemini");
    expect(appAt("http://127.0.0.1:51234/callback")?.local).toBe(true);
  });

  it("refuses look-alikes", () => {
    for (const uri of [
      "https://claude.ai.evil.com/api/mcp/auth_callback",
      "https://claude.ai/other",
      "https://claude.ai@evil.com/api/mcp/auth_callback",
      "http://claude.ai/api/mcp/auth_callback",
      "https://chatgpt.com/connector/oauth/a/../../g/evil",
      "https://evil.googleusercontent.com/r/x",
      "https://oauth-redirect.googleusercontent.com/r/x?next=https://evil.com",
      "http://localhost.evil.com/callback",
      "javascript:alert(1)",
      "not a url",
    ]) expect(appAt(uri), uri).toBeNull();
  });
});

describe("registering", () => {
  it("takes all six of Gemini's addresses, in an id of a sensible length", async () => {
    const { client_id, client_secret } = await register({ client_name: "Gemini", redirect_uris: gemini });
    expect(client_id.length).toBeLessThan(500);
    const client = await findClient(client_id, secret);
    for (const uri of gemini) expect(await client?.allows(uri)).toBe(true);
    expect(await client?.allows(gemini[0] + "x")).toBe(false);
    // No method given means a secret, which then has to be right.
    expect(await clientProven(client_id, client_secret!, secret)).toBe(true);
    expect(await clientProven(client_id, "wrong", secret)).toBe(false);
    expect(await clientProven(client_id, null, secret)).toBe(false);
  });

  it("refuses the lot if any address is not one we connect", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await registerClient({ redirect_uris: [...gemini, "https://evil.example/cb"] }, secret);
    expect(result).toMatchObject({ ok: false, error: "invalid_redirect_uri" });
  });

  it("lets an app on a computer use any port, but not another path", async () => {
    const { client_id, client_secret } = await register({ redirect_uris: ["http://localhost/callback"], token_endpoint_auth_method: "none" });
    expect(client_secret).toBeUndefined();
    const client = await findClient(client_id, secret);
    expect(await client?.allows("http://localhost:4312/callback")).toBe(true);
    expect(await client?.allows("http://localhost:4312/other")).toBe(false);
    expect(await client?.allows("http://127.0.0.1:4312/callback")).toBe(false);
  });

  it("does not accept an id it did not sign", async () => {
    const { client_id } = await register({ redirect_uris: [gemini[0]] });
    expect(await findClient(client_id.slice(0, -2) + "AA", secret)).toBeNull();
    expect(await clientProven("made-up", null, secret)).toBe(false);
  });
});

describe("apps that describe themselves at an address", () => {
  const id = "https://chatgpt.com/oauth/client.json";
  const document = { client_id: id, client_name: "ChatGPT <b>", redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"] };

  it("reads the description, once", async () => {
    const fetched = vi.fn<typeof fetch>(async () => Response.json(document));
    vi.stubGlobal("fetch", fetched);
    const client = await findClient(id, secret);
    expect(client?.name).toBe("ChatGPT b");
    expect(await client?.allows(document.redirect_uris[0])).toBe(true);
    expect(await client?.allows("https://chatgpt.com/connector/oauth/x")).toBe(false);
    await findClient(id, secret);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(fetched.mock.calls[0][1]).toMatchObject({ redirect: "error" });
  });

  it("fetches nothing from anywhere else, and refuses a borrowed description", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetched = vi.fn(async () => Response.json(document));
    vi.stubGlobal("fetch", fetched);
    for (const other of ["https://evil.example/c.json", "https://169.254.169.254/x", "https://chatgpt.com:8443/x", "https://chatgpt.com/", "http://chatgpt.com/x"]) {
      expect(await findClient(other, secret), other).toBeNull();
      expect(await clientProven(other, null, secret), other).toBe(false);
    }
    expect(fetched).not.toHaveBeenCalled();
    expect(await findClient("https://chatgpt.com/oauth/other.json", secret)).toBeNull();
  });
});
