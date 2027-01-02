import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as callback } from "../../app/api/auth/callback/route";
import { proxy } from "../../proxy";
import { OAUTH_COOKIE, SESSION_COOKIE } from "./config";
import { currentViewer, mayDeleteTasks, mayEditProject } from "./session";
import { signToken, verifyToken } from "./token";
import { requireWriteAccess } from "./write-access";

const db = vi.hoisted(() => ({ findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() }));
const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("../db", () => ({ prisma: { member: db } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (jar.token ? { value: jar.token } : undefined) }) }));

const secret = "off-team-test-secret-that-is-at-least-32-chars";
const base = "https://mission.example";

/** Comes back from Google as this person, and returns the session cookie. */
async function signIn(claims: Record<string, unknown> = {}) {
  const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 600;
  const idToken = `${part({ alg: "RS256" })}.${part({
    iss: "https://accounts.google.com", aud: "client", exp, nonce: "n", hd: "sheffield.ac.uk", email_verified: true,
    email: "stranger@sheffield.ac.uk", name: "Sam Stranger", given_name: "Sam", family_name: "Stranger", ...claims,
  })}.sig`;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id_token: idToken })));
  const flow = await signToken({ use: "oauth", state: "s", nonce: "n", verifier: "v", next: "/board", exp }, secret);
  const response = await callback(
    new NextRequest(`${base}/api/auth/callback?state=s&code=c`, { headers: { cookie: `${OAUTH_COOKIE}=${flow}` } }),
  );
  jar.token = response.cookies.get(SESSION_COOKIE)?.value;
  return response;
}

beforeEach(() => {
  for (const [name, value] of Object.entries({ GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "x", AUTH_SECRET: secret, AUTH_URL: base })) vi.stubEnv(name, value);
  for (const fn of Object.values(db)) fn.mockReset();
  // The database's match reads _ as any letter, so it can offer a lookalike.
  db.findMany.mockResolvedValue([{ id: "lead", name: "Sam Stranger", email: "strangez@sheffield.ac.uk" }]);
  jar.token = undefined;
});

describe("signing in from outside the team", () => {
  it("lets a university account that is not on the team list look, and nothing more, whatever their name", async () => {
    const response = await signIn();
    expect(response.headers.get("location")).toBe(`${base}/board`);
    expect(db.create).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
    expect(await verifyToken(jar.token, secret, "session")).toBeNull();

    const viewer = await currentViewer();
    expect(viewer).toMatchObject({ guest: true, offTeam: true, member: null });
    expect(mayEditProject(viewer)).toBe(false);
    expect(mayDeleteTasks(viewer)).toBe(false);
    expect((await requireWriteAccess())?.status).toBe(403);
    const send = (method: string) =>
      proxy(new NextRequest(`${base}/api/tasks`, { method, headers: { cookie: `${SESSION_COOKIE}=${jar.token}`, origin: base } }));
    expect((await send("POST")).status).toBe(403);
    expect((await send("GET")).status).toBe(200);
  });

  it("gives someone whose address is on file their own account", async () => {
    db.findMany.mockResolvedValue([{ id: "lead", email: "strangez@sheffield.ac.uk" }, { id: "member-1", email: "Stranger@sheffield.ac.uk" }]);
    await signIn();
    expect(await verifyToken(jar.token, secret, "session")).toMatchObject({ sub: "member-1" });
  });

  it("still turns away accounts from anywhere else", async () => {
    const response = await signIn({ email: "someone@gmail.com", hd: undefined });
    expect(response.headers.get("location")).toBe(`${base}/login?error=domain&next=%2Fboard`);
    expect(jar.token).toBeFalsy();
  });
});
