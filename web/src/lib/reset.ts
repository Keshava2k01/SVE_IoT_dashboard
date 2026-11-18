import type { PressSummary, Role } from './types';

export type ResetAvailability = {
  /** Show the Reset button. */
  allowed: boolean;
  /** Supervisors: whole minutes left in their reset window. null for admins (no limit). */
  minutesLeft: number | null;
};

/**
 * Same rule as server/src/services/reset.ts (the server enforces it; this only decides the UI):
 * supervisors within the window after the press's first stroke, admins any time, only when there
 * are strokes to remove.
 */
export function resetAvailability(p: PressSummary, role: Role | undefined, nowMs: number): ResetAvailability {
  const none = { allowed: false, minutesLeft: null };
  if (!role || role === 'viewer' || p.reset.strokes <= 0 || !p.reset.firstStrokeAt) return none;
  if (role === 'admin') return { allowed: true, minutesLeft: null };
  if (!p.reset.supervisorUntil) return none;
  const left = new Date(p.reset.supervisorUntil).getTime() - nowMs;
  return left > 0 ? { allowed: true, minutesLeft: Math.max(1, Math.ceil(left / 60_000)) } : none;
}
