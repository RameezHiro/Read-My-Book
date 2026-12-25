import { getUser, errJson } from '@/lib/server/auth';
import { stateFor, longestStreak, unlocksFor } from '@/lib/server/state';

export const runtime = 'nodejs';

// POST /api/activity {seconds, sectionId, recallCorrect?}
// Credited minutes: capped by elapsed wall-clock, each section counted once per day
// (plan.md 13.1). Returns streak + newly unlocked voices (server-decided, 13.3).
const counted = new Map<string, boolean>(); // userId:date:sectionId
const lastPost = new Map<string, number>();

export async function POST(req: Request) {
  try {
    const user = await getUser(req);
    const body = await req.json().catch(() => ({}));
    const seconds = Math.min(3600, Math.max(0, Number(body.seconds) || 0));
    const sectionId = String(body.sectionId || '').slice(0, 120);
    const today = new Date().toISOString().slice(0, 10);
    const s = stateFor(user.id);
    const before = unlocksFor(s);

    const now = Date.now();
    const prev = lastPost.get(user.id) || now;
    lastPost.set(user.id, now);
    const wallCap = Math.max(60, (now - prev) / 1000 + 60);

    let credited = Math.min(seconds, wallCap);
    const key = `${user.id}:${today}:${sectionId}`;
    if (sectionId && counted.has(key)) credited = 0;
    if (sectionId) counted.set(key, true);

    const mins = credited / 60;
    s.totalMinutes += mins;
    s.days[today] = (s.days[today] || 0) + mins;
    if (body.recallCorrect) s.recallCorrect += Number(body.recallCorrect) || 0;

    const unlocks = unlocksFor(s);
    return Response.json({
      creditedSeconds: Math.round(credited), totalMinutes: Math.floor(s.totalMinutes * 10) / 10,
      streak: longestStreak(s.days), unlocks,
      newUnlocks: unlocks.filter(u => !before.includes(u)),
    });
  } catch (e) { return errJson(e); }
}
