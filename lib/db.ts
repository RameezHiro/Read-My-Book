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
  // Cap ~200 MB, drop oldest first (plan.md 14).
  const rows = await db.audioCache.orderBy('createdAt').toArray();
  let total = rows.reduce((a, r) => a + r.bytes, 0);
  for (const r of rows) { if (total <= 200 * 1024 * 1024) break; await db.audioCache.delete(r.key); total -= r.bytes; }
}
export const getAudio = async (key: string) => (await db.audioCache.get(key))?.blob;
export const listBooks = (userId: string) => db.books.where('userId').equals(userId).toArray();
