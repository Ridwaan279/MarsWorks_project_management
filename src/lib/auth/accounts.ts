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
  const member = await prisma.member.findFirst({
    where: { email: { equals: identity.email, mode: "insensitive" } },
    select: { id: true },
  });
  if (!member) return null;
  await prisma.member.update({ where: { id: member.id }, data: { lastSignInAt: new Date() } });
  return member;
}
