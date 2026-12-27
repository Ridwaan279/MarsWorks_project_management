import type { Role } from "./auth/roles";

/** Missing or retired team assignments fall back to showing all teams. */
export function initialTeamFilter(teamId: string | undefined, teams: readonly { id: string }[]): string[] {
  return teamId && teams.some((team) => team.id === teamId) ? [teamId] : [];
}

/** Project leads work across every sub-team, so their view opens on everyone's. */
export function defaultTeamId(member: { role: Role; teamId: string | null } | null): string | undefined {
  if (member?.role === "PROJECT_LEAD") return undefined;
  return member?.teamId ?? undefined;
}
