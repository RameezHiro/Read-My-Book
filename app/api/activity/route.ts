import { getUser, errJson } from '@/lib/server/auth';
import { stateFor, longestStreak, unlocksFor, loadPersistedState, persistActivity } from '@/lib/server/state';

export const runtime = 'nodejs';

// POST /api/activity {seconds, sectionId, recallCorrect?}
// Credited minutes: capped by elapsed wall-clock, each section counted once per day
// (plan.md 13.1). Returns streak + newly unlocked voices (server-decided, 13.3).
const counted = new Map<string, boolean>(); // userId:date:sectionId
const lastPost = new Map<string, number>();
const recallCredited = new Map<string, number>(); // userId:date -> recall answers credited today
const RECALL_DAILY_CAP = 30;

export async function POST(req: Request) {
  try {
    const user = await getUser(req);
    const body = await req.json().catch(() => ({}));
    // B-03: strict input validation — types, ranges, and per-day caps.
    if (body.seconds !== undefined && (typeof body.seconds !== 'number' || !Number.isFinite(body.seconds) || body.seconds < 0 || body.seconds > 3600))
      return Response.json({ code: 'TOO_LONG', message: 'Invalid seconds.' }, { status: 400 });
    if (body.recallCorrect !== undefined && (!Number.isInteger(body.recallCorrect) || body.recallCorrect < 0 || body.recallCorrect > 3))
      return Response.json({ code: 'TOO_LONG', message: 'Invalid recallCorrect.' }, { status: 400 });
    if (body.dailyGoalMin !== undefined && (!Number.isInteger(body.dailyGoalMin) || body.dailyGoalMin < 1 || body.dailyGoalMin > 120))
      return Response.json({ code: 'TOO_LONG', message: 'Invalid dailyGoalMin.' }, { status: 400 });
    const seconds = Math.min(3600, Math.max(0, Number(body.seconds) || 0));
    const sectionId = typeof body.sectionId === 'string' ? body.sectionId.slice(0, 120) : '';
    // SRV-011: trust the client's local date when it is a real YYYY-MM-DD within
    // a day of the server day (timezones), else fall back to server UTC day.
    const serverDay = new Date().toISOString().slice(0, 10);
    let today = serverDay;
    if (typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)) {
      const diff = Math.abs(new Date(body.localDate + 'T00:00:00Z').getTime() - new Date(serverDay + 'T00:00:00Z').getTime()) / 864e5;
      if (Number.isFinite(diff) && diff <= 1) today = body.localDate;
    }
    await loadPersistedState(user.id); // B-02: rehydrate from Supabase when configured
    const s = stateFor(user.id);
    if (body.dailyGoalMin) s.goalMin = body.dailyGoalMin;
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
    let recallNow = 0;
    if (body.recallCorrect) {
      const rKey = `${user.id}:${today}`;
      const already = recallCredited.get(rKey) || 0;
      const credit = Math.min(body.recallCorrect, Math.max(0, RECALL_DAILY_CAP - already));
      recallCredited.set(rKey, already + credit);
      s.recallCorrect += credit;
      recallNow = credit;
    }

    const unlocks = unlocksFor(s);
    await persistActivity(user.id, today, s, unlocks.filter(u => !before.includes(u)), recallNow);
    return Response.json({
      creditedSeconds: Math.round(credited), totalMinutes: Math.floor(s.totalMinutes * 10) / 10,
      streak: longestStreak(s.days, s.goalMin || 5), unlocks,
      newUnlocks: unlocks.filter(u => !before.includes(u)),
    });
  } catch (e) { return errJson(e); }
}
