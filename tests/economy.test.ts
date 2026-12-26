import { describe, it, expect } from 'vitest';
import { longestStreak } from '../lib/server/state';
import { sniffFile, sampleBook } from '../lib/extract/extract';

describe('F-06 sniffFile', () => {
  it('rejects binary renamed .txt', async () => {
    const f = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0xff, 0xfe, 0x01, 0x02])], 'evil.txt', { type: 'text/plain' });
    await expect(sniffFile(f)).rejects.toThrow('unsupported');
  });
  it('rejects non-PDF named .pdf', async () => {
    const f = new File(['hello'], 'fake.pdf', { type: 'application/pdf' });
    await expect(sniffFile(f)).rejects.toThrow('unsupported');
  });
  it('accepts real PDF header and plain text', async () => {
    await expect(sniffFile(new File(['%PDF-1.7 rest'], 'a.pdf'))).resolves.toBeUndefined();
    await expect(sniffFile(new File(['Hello world. This is text.'], 'a.txt'))).resolves.toBeUndefined();
  });
  it('rejects zip-magic mismatch for docx', async () => {
    const f = new File(['not a zip'], 'a.docx');
    await expect(sniffFile(f)).rejects.toThrow('unsupported');
  });
});

describe('E-04 sample length', () => {
  it('sample book is over a minute of listening (>900 chars)', () => {
    const chars = sampleBook().chapters.flatMap(c => c.sentences).reduce((a, s) => a + s.text.length, 0);
    expect(chars).toBeGreaterThan(900);
  });
});

describe('E-02 goal-aware streaks (server)', () => {
  it('days below goal do not count (missed day bridged once by freeze)', () => {
    const days = { '2026-12-20': 10, '2026-12-21': 2, '2026-12-22': 10, '2026-12-23': 10 };
    // 21st is below goal → not a streak day; freeze bridges it: 20, (21 frozen), 22, 23 = streak of 3 qualifying days
    expect(longestStreak(days, 5)).toBe(3);
    // without the bridge the run 22–23 would be 2 — two missed days cannot be bridged:
    const days2 = { '2026-12-20': 10, '2026-12-23': 10, '2026-12-24': 10 };
    expect(longestStreak(days2, 5)).toBe(2);
  });
  it('one missed day bridged by freeze', () => {
    const days = { '2026-12-20': 10, '2026-12-22': 10, '2026-12-23': 10 };
    expect(longestStreak(days, 5)).toBe(3);
  });
  it('0-minute day never counts', () => {
    expect(longestStreak({ '2026-12-20': 0 }, 5)).toBe(0);
    expect(longestStreak({ '2026-12-20': 1 }, 5)).toBe(0);
  });
});
