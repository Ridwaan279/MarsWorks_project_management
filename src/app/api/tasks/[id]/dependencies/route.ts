import { NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { lockDependencies, wouldCycle } from "@/lib/dependencies";

const createDependency = z.object({
  /** The task that must finish first. */
  predecessorId: z.string().min(1),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireWriteAccess();
  if (denied) return denied;
  const { id } = await context.params;
  const parsed = createDependency.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid dependency", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const { predecessorId } = parsed.data;

  if (predecessorId === id) {
    return NextResponse.json(
      { error: "A task cannot wait on itself." },
      { status: 400 },
    );
  }

  const refuse = (error: string, status: number) => NextResponse.json({ error }, { status });
  return prisma.$transaction(async (tx) => {
    await lockDependencies(tx);
    const both = await tx.task.count({ where: { id: { in: [id, predecessorId] } } });
    if (both !== 2) return refuse("Unknown task", 404);
    if (await wouldCycle(tx, predecessorId, id)) {
      return refuse("That would make the two tasks wait on each other. Remove the existing link first.", 409);
    }
    const existing = await tx.taskDependency.findFirst({
      where: { predecessorId, successorId: id },
      select: { id: true },
    });
    if (existing) return refuse("Already linked.", 409);

    const dependency = await tx.taskDependency.create({ data: { predecessorId, successorId: id } });
    return NextResponse.json(dependency, { status: 201 });
  });
}
