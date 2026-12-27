/**
 * The keys an AI app holds, from Allow to disconnecting.
 *
 * Allow makes an AiConnection row and a code, good for two minutes, that the
 * app swaps for an access token (an hour) and a refresh token (used once, for
 * the next pair). All are signed rather than stored, and all name the row, so
 * deleting it ends them together. Every use reads the row and the member
 * again: someone taken off the team loses their AI connections at once.
 */
import { prisma } from "@/lib/db";
import { fingerprint, pkceChallenge, signToken, verifyToken, type TokenClaims } from "@/lib/auth/token";

export const MCP_PATH = "/api/mcp";
export const SCOPE = "tasks";
export const ACCESS_SECONDS = 3600;
const CODE_SECONDS = 120;
/** A connection nobody uses for this long has to be made again. */
export const IDLE_DAYS = 90;
/** An app whose refresh got no answer may ask again with the same token. */
const RETRY_SECONDS = 60;

interface CodeClaims extends TokenClaims {
  use: "ai-code";
  sub: string;
  challenge: string;
  redirect: string;
}
interface AccessClaims extends TokenClaims {
  use: "ai-access";
  sub: string;
  aud: string;
}
interface RefreshClaims extends TokenClaims {
  use: "ai-refresh";
  sub: string;
  aud: string;
  n: number;
}

const seconds = () => Math.floor(Date.now() / 1000);
const idleLimit = () => new Date(Date.now() + IDLE_DAYS * 86_400_000);
const clientHash = async (clientId: string, secret: string) => (await fingerprint(`client:${clientId}`, secret)).slice(0, 32);

/** Someone pressed Allow: the code that says so. */
export async function grant(
  input: { memberId: string; app: string; clientId: string; challenge: string; redirectUri: string },
  secret: string,
): Promise<string> {
  // Clear out this person's lapsed connections, and ones allowed but never
  // finished, so the list on the AI page is what is really connected.
  await prisma.aiConnection.deleteMany({
    where: {
      memberId: input.memberId,
      OR: [
        { expiresAt: { lt: new Date() } },
        { connectedAt: null, createdAt: { lt: new Date(Date.now() - CODE_SECONDS * 1000) } },
      ],
    },
  });
  const { id } = await prisma.aiConnection.create({
    data: {
      memberId: input.memberId,
      app: input.app,
      clientHash: await clientHash(input.clientId, secret),
      expiresAt: idleLimit(),
    },
    select: { id: true },
  });
  return signToken<CodeClaims>(
    {
      use: "ai-code",
      sub: id,
      challenge: input.challenge,
      redirect: (await fingerprint(input.redirectUri, secret)).slice(0, 22),
      exp: seconds() + CODE_SECONDS,
    },
    secret,
  );
}

export interface Tokens {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

async function tokens(id: string, n: number, audience: string, secret: string): Promise<Tokens> {
  return {
    access_token: await signToken<AccessClaims>(
      { use: "ai-access", sub: id, aud: audience, exp: seconds() + ACCESS_SECONDS },
      secret,
    ),
    token_type: "Bearer",
    expires_in: ACCESS_SECONDS,
    refresh_token: await signToken<RefreshClaims>(
      { use: "ai-refresh", sub: id, aud: audience, n, exp: seconds() + IDLE_DAYS * 86_400 },
      secret,
    ),
    scope: SCOPE,
  };
}

const WITH_MEMBER = { member: { select: { id: true, name: true, email: true, teamId: true } } } as const;

/** The connection, if it is still good and its person still on the team. */
async function live(id: string) {
  const connection = await prisma.aiConnection.findUnique({ where: { id }, include: WITH_MEMBER });
  if (!connection || connection.expiresAt <= new Date() || !connection.member.email) return null;
  return connection;
}

/** The code for the first pair of tokens; null if it is no good. */
export async function redeemCode(
  input: { code: string; clientId: string; redirectUri: string; verifier: string; audience: string },
  secret: string,
): Promise<Tokens | null> {
  const claims = await verifyToken<CodeClaims>(input.code, secret, "ai-code");
  if (!claims) return null;
  if ((await fingerprint(input.redirectUri, secret)).slice(0, 22) !== claims.redirect) return null;
  if ((await pkceChallenge(input.verifier)) !== claims.challenge) return null;
  const connection = await live(claims.sub);
  if (!connection || connection.clientHash !== (await clientHash(input.clientId, secret))) return null;
  // Once only, even for two requests at the same moment.
  const first = await prisma.aiConnection.updateMany({
    where: { id: claims.sub, connectedAt: null },
    data: { connectedAt: new Date() },
  });
  if (first.count === 0) {
    // Used twice: one of the two was not the app. End it for both.
    await prisma.aiConnection.deleteMany({ where: { id: claims.sub } });
    return null;
  }
  return tokens(claims.sub, 0, input.audience, secret);
}

/** A refresh token for the next pair; null if it is no good. */
export async function refresh(
  input: { refreshToken: string; clientId: string; audience: string },
  secret: string,
): Promise<Tokens | null> {
  const claims = await verifyToken<RefreshClaims>(input.refreshToken, secret, "ai-refresh");
  if (!claims || claims.aud !== input.audience) return null;
  const connection = await live(claims.sub);
  if (!connection || connection.clientHash !== (await clientHash(input.clientId, secret))) return null;

  const turned = await prisma.aiConnection.updateMany({
    where: { id: claims.sub, rotation: claims.n },
    data: { rotation: claims.n + 1, rotatedAt: new Date(), expiresAt: idleLimit() },
  });
  if (turned.count === 1) return tokens(claims.sub, claims.n + 1, input.audience, secret);

  // Already used. Moments ago, it is the app asking again; otherwise someone
  // has a copy.
  const now = await prisma.aiConnection.findUnique({
    where: { id: claims.sub },
    select: { rotation: true, rotatedAt: true },
  });
  if (!now) return null;
  const justNow = now.rotatedAt !== null && Date.now() - now.rotatedAt.getTime() < RETRY_SECONDS * 1000;
  if (now.rotation === claims.n + 1 && justNow) return tokens(claims.sub, now.rotation, input.audience, secret);
  await prisma.aiConnection.deleteMany({ where: { id: claims.sub } });
  return null;
}

export interface AiCaller {
  connectionId: string;
  app: string;
  expiresAt: number;
  member: { id: string; name: string; teamId: string | null };
}

/** Who an access token speaks for, or null. */
export async function callerFor(token: string | undefined, audience: string, secret: string): Promise<AiCaller | null> {
  const claims = await verifyToken<AccessClaims>(token, secret, "ai-access");
  if (!claims || claims.aud !== audience) return null;
  const connection = await live(claims.sub);
  if (!connection) return null;
  // For the AI page. To the nearest few minutes is plenty.
  if (!connection.lastUsedAt || Date.now() - connection.lastUsedAt.getTime() > 5 * 60_000) {
    await prisma.aiConnection.updateMany({ where: { id: connection.id }, data: { lastUsedAt: new Date() } });
  }
  const { id, name, teamId } = connection.member;
  return { connectionId: connection.id, app: connection.app, expiresAt: claims.exp, member: { id, name, teamId } };
}

export function connectionsOf(memberId: string) {
  return prisma.aiConnection.findMany({
    where: { memberId, connectedAt: { not: null }, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "asc" },
    select: { id: true, app: true, connectedAt: true, lastUsedAt: true },
  });
}

/** Ends one of this member's connections; someone else's is left alone. */
export async function disconnect(id: string, memberId: string): Promise<void> {
  await prisma.aiConnection.deleteMany({ where: { id, memberId } });
}
