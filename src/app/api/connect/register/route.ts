import { authSetup } from "@/lib/auth/config";
import { registerClient } from "@/lib/ai/clients";

const headers = { "Cache-Control": "no-store" };

/** An AI app introducing itself (RFC 7591). Stores nothing; see clients.ts. */
export async function POST(request: Request) {
  const setup = authSetup();
  if (setup.mode !== "on") return Response.json({ error: "temporarily_unavailable" }, { status: 503, headers });
  const result = await registerClient(await request.json().catch(() => null), setup.secret);
  return result.ok
    ? Response.json(result.body, { status: 201, headers })
    : Response.json({ error: result.error, error_description: result.description }, { status: 400, headers });
}
