import { NextResponse } from "next/server";
import { requireWriteAccess } from "@/lib/auth/write-access";
import { createTask, isMissingReference, MissingReferenceError, newTask, UnknownTeamError } from "@/lib/tasks/create";

export async function POST(request: Request) {
  const denied = await requireWriteAccess();
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const parsed = newTask.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid task", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(await createTask(parsed.data), { status: 201 });
  } catch (error) {
    if (error instanceof UnknownTeamError) {
      return NextResponse.json({ error: "Unknown team" }, { status: 400 });
    }
    if (error instanceof MissingReferenceError || isMissingReference(error)) {
      return NextResponse.json({ error: new MissingReferenceError().message }, { status: 400 });
    }
    console.error("Failed to create task", error);
    return NextResponse.json({ error: "Could not create task" }, { status: 500 });
  }
}
