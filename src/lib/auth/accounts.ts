/**
 * Finding the member account a Google sign-in belongs to: the one with their
 * university address on file, and nothing else. A name is not proof of who
 * someone is; two people can share one.
 *
 * No match means they are not on the team, and they get the same view-only
 * access as a guest. No account is made, so they are not in the assignee lists
 * either. Adding someone is described in docs/sign-in.md.
 */
import { prisma } from "../db";
import type { Identity } from "./google";

export async function memberForSignIn(identity: Identity): Promise<{ id: string } | null> {
  const member = await memberByEmail(identity.email);
  if (!member) return null;
  await prisma.member.update({ where: { id: member.id }, data: { lastSignInAt: new Date() } });
  return { id: member.id };
}

/**
 * The member with this address, ignoring case. The database's case-insensitive
 * match treats _ and % as wildcards, so what it finds is checked again here.
 */
export async function memberByEmail(email: string) {
  const found = await prisma.member.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, name: true, email: true, role: true, teamId: true },
  });
  return found.find((m) => sameEmail(m.email, email)) ?? null;
}

export function sameEmail(a: string | null, b: string): boolean {
  return a !== null && a.toLowerCase() === b.toLowerCase();
}
