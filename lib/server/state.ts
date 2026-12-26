import { VOICES } from '../voices';

// Shared server state helpers (kept out of route files — Next forbids extra exports there).
export interface MeState { totalMinutes: number; recallCorrect: number; days: Record<string, number>; goalMin: number; }
const memState = new Map<string, MeState>();
export function stateFor(userId: string): MeState {
  let s = memState.get(userId);
  if (!s) { s = { totalMinutes: 0, recallCorrect: 0, days: {}, goalMin: 5 }; memState.set(userId, s); }
  return s;
}
export function deleteState(userId: string) { memState.delete(userId); }
/**
 * E-02: a streak day only counts when the daily goal was met (minutes >= goalMin).
 * One missed day is bridged by a freeze, usable again 7+ days after its last use.
 */
export function longestStreak(days: Record<string, number>, goalMin = 5) {
  const qualified = Object.keys(days).filter(k => (days[k] || 0) >= goalMin).sort();
  let best = 0, cur = 0, prev: Date | null = null, lastFreeze = -Infinity;
  for (const k of qualified) {
    const d = new Date(k + 'T00:00:00');
    if (!prev) cur = 1;
    else {
      const gap = (d.getTime() - prev.getTime()) / 864e5;
      if (gap === 1) cur += 1;
      else if (gap === 2 && d.getTime() - lastFreeze >= 7 * 864e5) { cur += 1; lastFreeze = d.getTime(); }
      else cur = 1;
    }
    best = Math.max(best, cur); prev = d;
  }
  return best;
}
/** B-04: preference allow-list + type/range validation — unknown fields dropped, never stored. */
export function sanitizePrefs(body: any): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!body || typeof body !== 'object') return out;
  if (body.language === 'en-IN' || body.language === 'hi-IN') out.language = body.language;
  if (typeof body.voice_id === 'string' && /^[a-z_]+$/.test(body.voice_id) && body.voice_id.length <= 32) out.voice_id = body.voice_id;
  if (typeof body.speed === 'number' && Number.isFinite(body.speed)) out.speed = Math.min(2, Math.max(0.5, body.speed));
  if (typeof body.daily_goal_min === 'number' && Number.isFinite(body.daily_goal_min)) out.daily_goal_min = Math.min(120, Math.max(1, Math.round(body.daily_goal_min)));
  if (typeof body.recall_on === 'boolean') out.recall_on = body.recall_on;
  if (typeof body.display_name === 'string') out.display_name = body.display_name.slice(0, 80);
  if (body.a11y_json && typeof body.a11y_json === 'object' && !Array.isArray(body.a11y_json)) out.a11y_json = body.a11y_json;
  return out;
}

export function unlocksFor(s: MeState) {
  return VOICES.filter(v =>
    (!v.unlockMin || s.totalMinutes >= v.unlockMin) &&
    (!v.unlockDays || longestStreak(s.days, s.goalMin || 5) >= v.unlockDays) &&
    (!v.minRecall || s.recallCorrect >= v.minRecall)).map(v => v.id);
}
