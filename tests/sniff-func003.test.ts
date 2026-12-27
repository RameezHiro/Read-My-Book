import { describe, it, expect } from 'vitest';
import { sniffFile } from '../lib/extract/extract';

describe('FUNC-003 sniffFile Hindi TXT', () => {
  it('accepts a large Hindi TXT whose 4096-byte cut splits a Devanagari char', async () => {
    // Devanagari chars are 3 UTF-8 bytes; repeating a phrase puts a split
    // somewhere near every boundary alignment. Strict one-shot decode of the
    // first 4096 bytes rejects ~2/3 of these; streaming decode must accept.
    const hindi = 'यह किताब बहुत अच्छी है। '.repeat(600);
    const buf = new TextEncoder().encode(hindi);
    expect(buf.length).toBeGreaterThan(4096);
    const file = new File([buf], 'hindi.txt', { type: 'text/plain' });
    await expect(sniffFile(file)).resolves.toBeUndefined();
  });
  it('still rejects binary content renamed .txt', async () => {
    const file = new File([new Uint8Array([0x00, 0x9f, 0x80, 0xff, 0x01, 0x02])], 'fake.txt', { type: 'text/plain' });
    await expect(sniffFile(file)).rejects.toBeTruthy();
  });
});
