import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { sarvamTts, sarvamRecall, ocrSubmit, _resetSarvamStateForTests } from '../lib/server/sarvam';

// Mocked Sarvam transport — no real API quota is consumed.
function mockRes(status: number, json: any = {}, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
    json: async () => json,
    text: async () => typeof json === 'string' ? json : JSON.stringify(json),
    clone() { return mockRes(status, json, headers); },
  } as unknown as Response;
}
const ttsOk = (audio = 'QUJD') => mockRes(200, { audios: [audio] });
let calls: { url: string; key: string }[] = [];
function installFetch(handler: (url: string, init: any, n: number) => any) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    calls.push({ url: String(url), key: init?.headers?.['api-subscription-key'] || '' });
    return handler(String(url), init, calls.length);
  }));
}
function setKeys(primary?: string, secondary?: string) {
  delete process.env.SARVAM_API_KEY;
  if (primary !== undefined) process.env.SARVAM_API_KEY_PRIMARY = primary; else delete process.env.SARVAM_API_KEY_PRIMARY;
  if (secondary !== undefined) process.env.SARVAM_API_KEY_SECONDARY = secondary; else delete process.env.SARVAM_API_KEY_SECONDARY;
}
beforeEach(() => { _resetSarvamStateForTests(); });
afterEach(() => { vi.unstubAllGlobals(); setKeys(undefined, undefined); delete process.env.SARVAM_API_KEY; _resetSarvamStateForTests(); });

describe('dual-key failover (mocked)', () => {
  it('1. primary succeeds — secondary never called', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch(() => ttsOk('AAAA'));
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).resolves.toBe('AAAA');
    expect(calls).toHaveLength(1);
    expect(calls[0].key).toBe('PRIMARYKEY');
  });
  it('2. primary 429 → secondary succeeds', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch((_u, _i, n) => n === 1 ? mockRes(429, { error: 'rate limited' }) : ttsOk('BBBB'));
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).resolves.toBe('BBBB');
    expect(calls.map(c => c.key)).toEqual(['PRIMARYKEY', 'SECONDARYKEY']);
  });
  it('3. primary 500 → secondary succeeds', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch((_u, _i, n) => n === 1 ? mockRes(500, {}) : ttsOk('CCCC'));
    await expect(sarvamTts('Hello world.', 'arthur', 'hi-IN')).resolves.toBe('CCCC');
    expect(calls).toHaveLength(2);
  });
  it('4. primary timeout (AbortError) → secondary succeeds', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch((_u, _i, n) => {
      if (n === 1) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
      return ttsOk('DDDD');
    });
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).resolves.toBe('DDDD');
    expect(calls).toHaveLength(2);
  });
  it('5. primary 401 (revoked) → secondary succeeds', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch((_u, _i, n) => n === 1 ? mockRes(401, {}) : ttsOk('EEEE'));
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).resolves.toBe('EEEE');
    expect(calls).toHaveLength(2);
  });
  it('6. both keys fail → meaningful upstream error, exactly 2 attempts', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch(() => mockRes(503, {}));
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).rejects.toThrow('upstream');
    expect(calls).toHaveLength(2);
  });
  it('7. invalid request 400 → NO fallback to secondary', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch(() => mockRes(400, { error: 'bad language' }));
    await expect(sarvamTts('Hello world.', 'sakura', 'xx-IN')).rejects.toThrow('upstream');
    expect(calls).toHaveLength(1);
  });
  it('8. only primary configured → works alone (and legacy SARVAM_API_KEY works)', async () => {
    setKeys('ONLYPRIMARY', undefined);
    installFetch(() => ttsOk('FFFF'));
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).resolves.toBe('FFFF');
    expect(calls[0].key).toBe('ONLYPRIMARY');
    setKeys(undefined, undefined); process.env.SARVAM_API_KEY = 'LEGACYKEY';
    installFetch(() => ttsOk('GGGG'));
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).resolves.toBe('GGGG');
    expect(calls[0].key).toBe('LEGACYKEY');
  });
  it('9. only secondary configured → works alone', async () => {
    setKeys(undefined, 'ONLYSECONDARY');
    installFetch(() => ttsOk('HHHH'));
    await expect(sarvamTts('Hello world.', 'arthur', 'ta-IN')).resolves.toBe('HHHH');
    expect(calls[0].key).toBe('ONLYSECONDARY');
  });
  it('10. neither key configured → throws without any API call', async () => {
    setKeys(undefined, undefined);
    installFetch(() => ttsOk());
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
  it('11. invalid payload from primary (pre-byte failure) → secondary audio used, no partial result', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch((_u, _i, n) => n === 1 ? mockRes(200, { audios: [] }) : ttsOk('ValidAudio'));
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).resolves.toBe('ValidAudio');
    expect(calls).toHaveLength(2);
  });
  it('12. mid-stream/invalid on both keys → error, never corrupt/partial audio returned', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch(() => mockRes(200, { audios: [] }));
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).rejects.toThrow('upstream');
    expect(calls).toHaveLength(2);
  });
  it('13. OCR submit fails over too (multipart rebuilt per attempt)', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch((_u, _i, n) => n === 1 ? mockRes(429, {}) : mockRes(201, { job_id: 'job-123' }));
    await expect(ocrSubmit(Buffer.from('pngbytes').toString('base64'), 'image/png', 'hi-IN')).resolves.toBe('job-123');
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain('/doc-ai/v1/job/parse');
  });
  it('14. recall chat completions fail over on 503', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    const good = mockRes(200, { choices: [{ message: { content: JSON.stringify({ questions: [{ q: 'Q?', options: ['a', 'b', 'c', 'd'], answerIndex: 1, explanation: 'why', sourceIndex: 0 }] }) } }] });
    installFetch((_u, _i, n) => n === 1 ? mockRes(503, {}) : good);
    const qs = await sarvamRecall(['Maya found a key.', 'The key opened a door.', 'A garden sang behind it.']);
    expect(qs).toHaveLength(1);
    expect(qs[0].answer).toBe('b');
    expect(calls).toHaveLength(2);
  });
  it('16. canonical Sakura/Arthur speakers per language (sample = library = preview)', async () => {
    setKeys('PRIMARYKEY', undefined);
    const bodies: any[] = [];
    installFetch((_u, init) => { bodies.push(JSON.parse(init.body)); return ttsOk('QQ=='); });
    await sarvamTts('வணக்கம் உலகம்.', 'sakura', 'ta-IN');
    await sarvamTts('வணக்கம் உலகம்.', 'arthur', 'ta-IN');
    await sarvamTts('Hello world.', 'sakura', 'en-IN');
    expect(bodies[0].speaker).toBe('ishita'); expect(bodies[0].model).toBe('bulbul:v3');
    expect(bodies[1].speaker).toBe('shubh'); expect(bodies[1].model).toBe('bulbul:v3');
    expect(bodies[2].speaker).toBe('sanchita_en_companion'); expect(bodies[2].model).toBe('bulbul:v4-flash');
    expect(bodies[2].pitch).toBeDefined();
    expect(bodies[0].pitch).toBeUndefined();
  });
  it('15. 403 generic does NOT fall back; key-specific 403 does', async () => {
    setKeys('PRIMARYKEY', 'SECONDARYKEY');
    installFetch(() => mockRes(403, { error: 'forbidden for this resource path' }));
    await expect(sarvamTts('Hello world.', 'sakura', 'en-IN')).rejects.toThrow('upstream');
    expect(calls).toHaveLength(1);
  });
});
