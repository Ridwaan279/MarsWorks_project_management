import { SESSION_DAYS } from "./config";
import { signToken, type TokenClaims } from "./token";

/** A different token purpose keeps guests separate from member sessions. */
export interface GuestClaims extends TokenClaims {
  use: "guest";
  /** Signed in with a university account that is not on the team list. */
  offTeam?: true;
}

export function guestCookieValue(secret: string, offTeam = false): Promise<string> {
  return signToken<GuestClaims>(
    { use: "guest", ...(offTeam ? { offTeam } : {}), exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86_400 },
    secret,
  );
}
