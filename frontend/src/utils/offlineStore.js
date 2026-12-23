import { openDB } from 'idb';

const DB_NAME = 'krikbuzz-offline-db';
const DB_VERSION = 1;
const STORE_NAME = 'scorecards';

async function getDb() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'matchId' });
      }
    },
  });
}

/**
 * Persists the last successfully synchronized public match scorecard in IndexedDB.
 * NEVER stores JWT tokens, passwords, private chat, AI prompts, or admin data.
 */
export async function saveOfflineScorecard(snapshot) {
  if (!snapshot?.match?.matchId) return;
  try {
    const db = await getDb();
    await db.put(STORE_NAME, {
      matchId: snapshot.match.matchId,
      snapshot,
      lastSeq: snapshot.lastSeq ?? snapshot.match.lastSeq ?? 0,
      matchCycle: snapshot.match.matchCycle,
      syncedAt: new Date().toISOString(),
    });
  } catch {
    // Gracefully ignore storage errors (e.g. restricted private browsing).
  }
}

export async function loadOfflineScorecard(matchId = 'demo') {
  try {
    const db = await getDb();
    return (await db.get(STORE_NAME, matchId)) || null;
  } catch {
    return null;
  }
}
