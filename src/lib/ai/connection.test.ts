import { beforeEach, describe, expect, it, vi } from "vitest";
import { pkceChallenge } from "@/lib/auth/token";
import { callerFor, disconnect, grant, redeemCode, refresh } from "./connection";

interface Row { id: string; memberId: string; rotation: number; rotatedAt: Date | null; connectedAt: Date | null; lastUsedAt: Date | null; createdAt: Date; expiresAt: Date }
const state = vi.hoisted(() => ({ rows: [] as Row[], member: { id: "m1", name: "Kai", email: "kai@example.test" as string | null, teamId: "t1" } }));

/** Enough of the database to run the real rules against. */
vi.mock("@/lib/db", () => {
  const fits = (row: Row, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([k, v]) => {
      if (k === "OR") return (v as Record<string, unknown>[]).some((w) => fits(row, w));
      const value = row[k as keyof Row];
      return v !== null && typeof v === "object" && "lt" in v ? value !== null && value < (v.lt as Date) : value === v;
    });
  return {
    prisma: {
      aiConnection: {
        create: async ({ data }: { data: Partial<Row> }) => {
          const row = { id: `c${state.rows.length + 1}`, rotation: 0, rotatedAt: null, connectedAt: null, lastUsedAt: null, createdAt: new Date(), ...data } as Row;
          state.rows.push(row);
          return row;
        },
        findUnique: async ({ where }: { where: { id: string } }) => {
          const row = state.rows.find((r) => r.id === where.id);
          return row ? { ...row, member: state.member } : null;
        },
        updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
          const found = state.rows.filter((r) => fits(r, where));
          for (const row of found) Object.assign(row, data);
          return { count: found.length };
        },
        deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
          state.rows = state.rows.filter((r) => !fits(r, where));
          return { count: 0 };
        },
      },
    },
  };
});

const secret = "ai-connection-test-secret-at-least-32-chars";
const audience = "https://mission.example/api/mcp";
const redirectUri = "https://claude.ai/api/mcp/auth_callback";
const verifier = "v".repeat(50);
const ask = { memberId: "m1", app: "Claude", clientId: "app", redirectUri };

async function connect() {
  const code = await grant({ ...ask, challenge: await pkceChallenge(verifier) }, secret);
  const redeem = (change = {}) => redeemCode({ code, clientId: "app", redirectUri, verifier, audience, ...change }, secret);
  return { code, redeem };
}
const next = (refreshToken: string, change = {}) => refresh({ refreshToken, clientId: "app", audience, ...change }, secret);
const caller = (token?: string, at = audience) => callerFor(token, at, secret);

beforeEach(() => {
  state.rows = [];
  state.member.email = "kai@example.test";
  vi.useRealTimers();
});

describe("connecting", () => {
  it("swaps a code for keys that speak for the person who allowed it", async () => {
    const { redeem } = await connect();
    const keys = await redeem();
    expect(await caller(keys!.access_token)).toMatchObject({ app: "Claude", member: { id: "m1", name: "Kai" } });
    // Not the other kinds of token, nor at another site.
    expect(await caller(keys!.refresh_token)).toBeNull();
    expect(await caller(keys!.access_token, "https://other.example/api/mcp")).toBeNull();
    expect(await caller(undefined)).toBeNull();
  });

  it("refuses a code from another app, address or verifier, without using it up", async () => {
    const { redeem } = await connect();
    expect(await redeem({ clientId: "other" })).toBeNull();
    expect(await redeem({ redirectUri: "https://claude.com/api/mcp/auth_callback" })).toBeNull();
    expect(await redeem({ verifier: "w".repeat(50) })).toBeNull();
    expect(await redeem()).not.toBeNull();
  });

  it("ends the connection if a code is used twice", async () => {
    const { redeem } = await connect();
    const keys = await redeem();
    expect(await redeem()).toBeNull();
    expect(await caller(keys!.access_token)).toBeNull();
  });

  it("refuses a code after two minutes, and an access token after an hour", async () => {
    vi.useFakeTimers();
    const late = await connect();
    vi.advanceTimersByTime(121_000);
    expect(await late.redeem()).toBeNull();
    const keys = await (await connect()).redeem();
    vi.advanceTimersByTime(3_601_000);
    expect(await caller(keys!.access_token)).toBeNull();
    expect(await next(keys!.refresh_token)).not.toBeNull();
  });
});

describe("staying connected", () => {
  it("gives a new pair each time, and the same place to an app that asks again", async () => {
    const first = await (await connect()).redeem();
    const second = await next(first!.refresh_token);
    const again = await next(first!.refresh_token);
    expect(second && again).toBeTruthy();
    expect(await next(again!.refresh_token)).not.toBeNull();
    expect(state.rows[0].rotation).toBe(2);
  });

  it("ends the connection when an old refresh token comes back later", async () => {
    vi.useFakeTimers();
    const first = await (await connect()).redeem();
    const second = await next(first!.refresh_token);
    vi.advanceTimersByTime(61_000);
    expect(await next(first!.refresh_token)).toBeNull();
    expect(await next(second!.refresh_token)).toBeNull();
    expect(await caller(second!.access_token)).toBeNull();
  });

  it("refuses a refresh token given by another app", async () => {
    const keys = await (await connect()).redeem();
    expect(await next(keys!.refresh_token, { clientId: "other" })).toBeNull();
    expect(await next(keys!.refresh_token)).not.toBeNull();
  });
});

describe("ending it", () => {
  it("stops at once when disconnected, and only by its owner", async () => {
    const keys = await (await connect()).redeem();
    await disconnect("c1", "someone-else");
    expect(await caller(keys!.access_token)).not.toBeNull();
    await disconnect("c1", "m1");
    expect(await caller(keys!.access_token)).toBeNull();
    expect(await next(keys!.refresh_token)).toBeNull();
  });

  it("stops at once when the person is taken off the team", async () => {
    const keys = await (await connect()).redeem();
    state.member.email = null;
    expect(await caller(keys!.access_token)).toBeNull();
    expect(await next(keys!.refresh_token)).toBeNull();
  });
});
