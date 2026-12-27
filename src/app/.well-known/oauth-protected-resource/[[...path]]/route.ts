import { authSetup, publicOrigin } from "@/lib/auth/config";
import { MCP_PATH, SCOPE } from "@/lib/ai/connection";
import { resourceAt } from "@/lib/ai/request";

/** What an AI app is connecting to, and who signs people in (RFC 9728). At
 *  the root, and at the address made from the connector's own path. */
export async function GET(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  const { path } = await context.params;
  const known = !path || `/${path.join("/")}` === MCP_PATH;
  if (!known || authSetup().mode !== "on") return new Response(null, { status: 404 });
  const origin = publicOrigin(request);
  return Response.json(
    {
      resource: resourceAt(origin),
      resource_name: "MarsWorks Mission Control",
      authorization_servers: [origin],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ["header"],
      resource_documentation: `${origin}/connect`,
    },
    { headers: { "Access-Control-Allow-Origin": "*" } },
  );
}
