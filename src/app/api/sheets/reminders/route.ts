import { NextResponse } from "next/server";
import { z } from "zod";
import { publicOrigin } from "@/lib/auth/config";
import { prisma } from "@/lib/db";
import { loadProjectView } from "@/lib/project";
import { buildReminders } from "@/lib/reminders";
import { syncConfigured, syncSecretMatches } from "@/lib/sheets/auth";

/** Everyone has to be asked for by name, so a mistake cannot email the team. */
const payload = z.union([
  z.strictObject({ everyone: z.literal(true) }),
  z.strictObject({ to: z.array(z.string().trim().min(3).max(200)).min(1).max(100) }),
]);

/**
 * The week's reminder emails, written but not sent: the Apps Script in the
 * team sheet sends them. Guarded by the sheet's secret, as the reply contains
 * members' addresses. See docs/weekly-reminders.md.
 */
export async function POST(request: Request) {
  if (!syncConfigured()) {
    return NextResponse.json({ error: "Not configured: set SHEETS_SYNC_SECRET in Vercel." }, { status: 503 });
  }
  if (!syncSecretMatches(request.headers.get("x-sync-secret"))) {
    return NextResponse.json({ error: "Wrong or missing sync secret." }, { status: 401 });
  }
  const parsed = payload.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Say who to remind: a list of addresses, or everyone." }, { status: 400 });
  }
  const [project, members] = await Promise.all([
    loadProjectView(),
    prisma.member.findMany({ select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }),
  ]);
  const only = "to" in parsed.data ? parsed.data.to : undefined;
  return NextResponse.json(buildReminders(project, members, publicOrigin(request), only), {
    headers: { "Cache-Control": "no-store" },
  });
}
