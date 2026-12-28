import { beforeEach, describe, expect, test, vi } from 'vitest';

import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { SqliteTTSCacheStore } from '@/services/tts/providers/sqliteCacheStore';

const BOUNDARIES = [{ offset: 0, duration: 1_000_000, text: 'word' }];

const entry = (size: number, fill = 1) => ({
  audio: new Uint8Array(size).fill(fill).buffer as ArrayBuffer,
  boundaries: BOUNDARIES,
  durationMs: 1234,
});

describe('SqliteTTSCacheStore', () => {
  let db: NodeDatabaseService;

  beforeEach(async () => {
    db = await NodeDatabaseService.open(':memory:');
  });

  const makeStore = (budgetBytes: number, startAt = 1_000) => {
    let now = startAt;
    return new SqliteTTSCacheStore(db, { budgetBytes, now: () => now++ });
  };

  test('round-trips audio, boundaries, and duration', async () => {
    const store = makeStore(1024 * 1024);
    await store.put('key1', entry(64, 7), { provider: 'edge-tts', voice: 'v1' });
    const got = await store.get('key1');
    expect(got).not.toBeNull();
    expect(got!.audio.byteLength).toBe(64);
    expect(new Uint8Array(got!.audio)[0]).toBe(7);
    expect(got!.boundaries).toEqual(BOUNDARIES);
    expect(got!.durationMs).toBe(1234);
  });

  test('misses return null', async () => {
    const store = makeStore(1024);
    await expect(store.get('nope')).resolves.toBeNull();
  });

  test('hits hand back an independent buffer per call', async () => {
    const store = makeStore(1024 * 1024);
    await store.put('key1', entry(16));
    const a = await store.get('key1');
    const b = await store.get('key1');
    expect(a!.audio).not.toBe(b!.audio);
  });

  test('evicts the least recently used entries once over budget', async () => {
    const store = makeStore(300);
    await store.put('a', entry(120));
    await store.put('b', entry(120));
    // Touch `a` so `b` becomes the oldest.
    await store.get('a');
    // 120*3 > 300: someone must go, and it must be `b`.
    await store.put('c', entry(120));
    expect(await store.get('b')).toBeNull();
    expect(await store.get('a')).not.toBeNull();
    expect(await store.get('c')).not.toBeNull();
  });

  test('an entry larger than the whole budget is not cached', async () => {
    const store = makeStore(100);
    await store.put('huge', entry(500));
    expect(await store.get('huge')).toBeNull();
  });

  test('replacing an entry under the same key does not double-count its size', async () => {
    const store = makeStore(300);
    await store.put('a', entry(200));
    await store.put('a', entry(200));
    await store.put('b', entry(90));
    // 200 + 90 fits: replacing `a` must not have evicted anything.
    expect(await store.get('a')).not.toBeNull();
    expect(await store.get('b')).not.toBeNull();
  });

  test('a second store over the same database sees persisted entries', async () => {
    const store = makeStore(1024 * 1024);
    await store.put('key1', entry(32));
    await store.flush();
    const reopened = makeStore(1024 * 1024, 9_000);
    const got = await reopened.get('key1');
    expect(got).not.toBeNull();
    expect(got!.boundaries).toEqual(BOUNDARIES);
  });
});

describe('SqliteTTSCacheStore split sentences in character voices', () => {
  let db: NodeDatabaseService;

  beforeEach(async () => {
    db = await NodeDatabaseService.open(':memory:');
  });

  const makeStore = (budgetBytes: number) => {
    let now = 1_000;
    return new SqliteTTSCacheStore(db, { budgetBytes, now: () => now++ });
  };

  const putDurations = async (
    store: SqliteTTSCacheStore,
    durations: Record<string, number>,
    voice = 'v',
  ) => {
    for (const [key, durationMs] of Object.entries(durations)) {
      await store.put(key, { ...entry(4), durationMs }, { voice });
    }
  };

  test('a sentence stored in parts lasts as long as all of them', async () => {
    const store = makeStore(1024 * 1024);
    await store.registerSectionMarks(5, ['0:0', '1:0', '2:0', '3:0']);
    await putDurations(store, { kTag: 1000, kStay: 2000, kNo: 4000 });
    await putDurations(store, { kGo: 3000, kYes: 5000 }, 'tom');
    await store.recordMarkKey(5, 0, 'kTag', ['kGo']);
    await store.recordMarkKey(5, 1, 'kStay');
    // Its first part is stored no more.
    await store.recordMarkKey(5, 2, 'kNo', ['kGone']);
    await store.recordMarkKey(5, 3, 'kYes', ['kTag']);
    expect(await store.getSectionDurations(5, 'v')).toEqual(
      new Map([
        [0, 4],
        [1, 2],
      ]),
    );
    // One can end in a character's voice.
    expect(await store.getSectionDurations(5, 'v', 'tom')).toEqual(
      new Map([
        [0, 4],
        [1, 2],
        [3, 6],
      ]),
    );
  });

  test('a sentence being stored again lasts as long as before or after, not in between', async () => {
    const store = makeStore(1024 * 1024);
    await store.registerSectionMarks(5, ['0:0']);
    await putDurations(store, { kGo: 1000, kTag: 1000, kGoNow: 3000, kTagNow: 5000 });
    await store.recordMarkKey(5, 0, 'kTag', ['kGo']);
    const execute = db.execute.bind(db);
    const lengths: unknown[] = [];
    const reads: Promise<unknown>[] = [];
    vi.spyOn(db, 'execute').mockImplementation(async (...args) => {
      const result = await execute(...args);
      reads.push(store.getSectionDurations(5, 'v').then((map) => lengths.push(map.get(0))));
      await new Promise((resolve) => setTimeout(resolve, 5));
      return result;
    });
    await store.recordMarkKey(5, 0, 'kTagNow', ['kGoNow']);
    await Promise.all(reads);
    expect(new Set(lengths)).toEqual(new Set([8]));
  });
});
