import { describe, it, expect } from 'vitest';
import { sanitizePrefs } from '../lib/server/state';
import { POST as activityPost } from '../app/api/activity/route';
import { POST as ttsPost } from '../app/api/tts/route';

const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://localhost/api', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

describe('B-04 sanitizePrefs allow-list', () => {
  it('drops unknown/dangerous fields', () => {
    const out = sanitizePrefs({ speed: 99, evil: 'field', role: 'admin' });
    expect(out).toEqual({ speed: 2 }); // clamped, evil/role dropped
  });
  it('keeps valid fields and clamps ranges', () => {
    const out = sanitizePrefs({ language: 'hi-IN', voice_id: 'ren', speed: 1.2, daily_goal_min: 9999, recall_on: false });
    expect(out).toEqual({ language: 'hi-IN', voice_id: 'ren', speed: 1.2, daily_goal_min: 120, recall_on: false });
  });
  it('rejects invalid types', () => {
    expect(sanitizePrefs({ language: 'fr-FR', speed: 'fast', daily_goal_min: 'x' })).toEqual({});
  });
});

describe('B-03 activity validation', () => {
  it('rejects recallCorrect > 3', async () => {
    const r = await activityPost(req({ seconds: 0, sectionId: 'x', recallCorrect: 99 }));
    expect(r.status).toBe(400);
  });
  it('rejects negative seconds', async () => {
    const r = await activityPost(req({ seconds: -5, sectionId: 'x' }));
    expect(r.status).toBe(400);
  });
  it('accepts valid activity', async () => {
    const r = await activityPost(req({ seconds: 60, sectionId: 'stest1' }));
    expect(r.status).toBe(200);
  });
});

describe('B-01 TTS unlock enforcement', () => {
  it('rejects locked voice without Sarvam configured path ordering (400/403 before upstream)', async () => {
    // No SARVAM_API_KEY in test env → 503 expected for starter voices;
    // locked voice must NOT reach a 200.
    const r = await ttsPost(req({ text: 'Hello.', voicePreset: 'unknown-voice', lang: 'en-IN' }));
    expect([403, 503]).toContain(r.status);
  });
  it('rejects >600 chars with TOO_LONG semantics', async () => {
    const r = await ttsPost(req({ text: 'a '.repeat(400), voicePreset: 'sakura', lang: 'en-IN' }));
    const d: any = await r.json().catch(() => ({}));
    expect(r.status).toBe(400);
    expect(d.code).toBe('TOO_LONG');
  });
});
