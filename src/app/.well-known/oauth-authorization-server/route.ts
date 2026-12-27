import { authSetup, publicOrigin } from "@/lib/auth/config";
import { AUTH_METHODS } from "@/lib/ai/clients";
import { SCOPE } from "@/lib/ai/connection";

export const dynamic = "force-dynamic";

/** How an AI app signs someone in here (RFC 8414). */
export function GET(request: Request) {
  if (authSetup().mode !== "on") return new Response(null, { status: 404 });
  const origin = publicOrigin(request);
  return Response.json(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/connect/authorize`,
      token_endpoint: `${origin}/api/connect/token`,
      registration_endpoint: `${origin}/api/connect/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: AUTH_METHODS,
      scopes_supported: [SCOPE, "offline_access"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
      service_documentation: `${origin}/connect`,
    },
    { headers: { "Access-Control-Allow-Origin": "*" } },
  );
}
