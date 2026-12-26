import Dexie, { type Table } from 'dexie';
import type { Book } from './types';

export interface AudioRow { key: string; userId: string; blob: Blob; bytes: number; createdAt: number; }
export interface PositionRow { bookId: string; userId: string; chapter: number; sentence: number; updatedAt: number; }

/** Device store (plan.md 14): books, audio cache, positions — all keyed by userId. */
class ReadoraDB extends Dexie {
  books!: Table<Book, string>;
  audioCache!: Table<AudioRow, string>;
  positions!: Table<PositionRow, string>;
  constructor() {
    super('readora');
    this.version(1).stores({ books: 'id, userId, createdAt', audioCache: 'key, userId, createdAt', positions: 'bookId' });
  }
}
export const db = new ReadoraDB();

export async function putAudio(key: string, userId: string, blob: Blob) {
  await db.audioCache.put({ key, userId, blob, bytes: blob.size, createdAt: Date.now() });
  // Cap ~200 MB, drop oldest first (plan.md 14). Cursor pass: one blob in memory
  // at a time (toArray() materialised every cached clip on every sentence).
  const CAP = 200 * 1024 * 1024;
  let total = 0;
  await db.audioCache.orderBy('createdAt').each(row => { total += row.bytes; });
  if (total <= CAP) return;
  const evict: string[] = [];
  await db.audioCache.orderBy('createdAt').each(row => { if (total > CAP) { evict.push(row.key); total -= row.bytes; } });
  for (const k of evict) await db.audioCache.delete(k);
}
export const getAudio = async (key: string) => (await db.audioCache.get(key))?.blob;
/** Library lists only metadata — original file Blobs are loaded on open (openBook fetches the full record). */
export async function listBooks(userId: string): Promise<Book[]> {
  const rows = await db.books.where('userId').equals(userId).toArray();
  return rows.map(({ file: _file, ...rest }) => rest as Book);
}
