import { NextResponse, type NextRequest } from "next/server";
import { siteUrl } from "@/lib/auth/config";
import { currentViewer } from "@/lib/auth/session";
import { disconnect } from "@/lib/ai/connection";

/** Disconnect, on the AI page. Only ever the person's own. */
export async function POST(request: NextRequest) {
  const { member } = await currentViewer();
  const id = (await request.formData().catch(() => null))?.get("id");
  if (member && typeof id === "string") await disconnect(id, member.id);
  return NextResponse.redirect(siteUrl(request, "/connect"), 303);
}
