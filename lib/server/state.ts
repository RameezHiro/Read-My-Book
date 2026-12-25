import { VOICES } from '../voices';

// Shared server state helpers (kept out of route files — Next forbids extra exports there).
export interface MeState { totalMinutes: number; recallCorrect: number; days: Record<string, number>; }
const memState = new Map<string, MeState>();
export function stateFor(userId: string): MeState {
  let s = memState.get(userId);
  if (!s) { s = { totalMinutes: 0, recallCorrect: 0, days: {} }; memState.set(userId, s); }
  return s;
}
export function deleteState(userId: string) { memState.delete(userId); }
export function longestStreak(days: Record<string, number>) {
  let best = 0, cur = 0, prev: Date | null = null;
  for (const k of Object.keys(days).sort()) {
    const d = new Date(k + 'T00:00:00');
    cur = prev && (d.getTime() - prev.getTime()) / 864e5 === 1 ? cur + 1 : 1;
    best = Math.max(best, cur); prev = d;
  }
  return best;
}
export function unlocksFor(s: MeState) {
  return VOICES.filter(v =>
    (!v.unlockMin || s.totalMinutes >= v.unlockMin) &&
    (!v.unlockDays || longestStreak(s.days) >= v.unlockDays) &&
    (!v.minRecall || s.recallCorrect >= v.minRecall)).map(v => v.id);
}
