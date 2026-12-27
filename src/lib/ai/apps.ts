/**
 * Which AI apps may connect, told apart by where they send people back to
 * after signing in. That address is the one thing about an app that cannot be
 * faked: whatever it calls itself, the key goes only there. So the site names
 * the app from the address, and refuses any address not listed here.
 */

export interface AiApp {
  /** What the site calls it. */
  name: string;
  /** Runs on the person's own computer, e.g. Claude Code. Any program there
   *  could be listening, so the consent page says more about it. */
  local: boolean;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const HOSTED: { name: string; origins: string[]; path: RegExp }[] = [
  { name: "Claude", origins: ["https://claude.ai", "https://claude.com"], path: /^\/api\/mcp\/auth_callback$/ },
  {
    name: "ChatGPT",
    origins: ["https://chatgpt.com"],
    path: /^\/(connector_platform_oauth_redirect|connector\/oauth\/[A-Za-z0-9_-]+)$/,
  },
  // Gemini registers all six of these at once and gives up if any is refused.
  {
    name: "Gemini",
    origins: [
      "https://oauth-redirect.googleusercontent.com",
      "https://oauth-redirect-sandbox.googleusercontent.com",
      "https://oauth-redirect-test.googleusercontent.com",
    ],
    path: /^\/(r|a)\/[A-Za-z0-9._~-]+$/,
  },
];

/** The app an address belongs to, or null if it is not one we connect. */
export function appAt(redirectUri: string): AiApp | null {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return null;
  }
  if (url.username || url.password || url.hash) return null;
  if (url.protocol === "http:" && LOOPBACK.has(url.hostname)) return { name: "An app on this computer", local: true };
  if (url.search) return null;
  const hosted = HOSTED.find((h) => h.origins.includes(url.origin) && h.path.test(url.pathname));
  return hosted ? { name: hosted.name, local: false } : null;
}

/**
 * An address in the form two are compared in. They must match exactly, except
 * that an app on someone's computer takes whichever port is free each time
 * (RFC 8252, section 7.3).
 */
export function comparable(redirectUri: string): string {
  if (!appAt(redirectUri)?.local) return redirectUri;
  const url = new URL(redirectUri);
  url.port = "";
  return url.toString();
}
