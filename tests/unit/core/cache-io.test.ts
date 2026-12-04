// F-01-AC12 (D-046): the danmaku (F-12-AC15) and TL;DR (F-03-AC11) caches do
// not rewrite an entry on every read, and trimming reads no values while the
// cache fits.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DANMAKU_CACHE_PREFIX, TLDR_CACHE_PREFIX, USED_REFRESH_MS } from '@/core/storage-usage';
import { DanmakuCache, type CacheEntry as DmEntry } from '@/features/danmaku/cache';
import { SummaryCache } from '@/features/tldr/cache';
import type { CacheEntry as TlEntry } from '@/features/tldr/cache-rules';

const local = fakeBrowser.storage.local;
const dm = (used: number, size = 10): DmEntry => ({ t: used, used, total: 0, heatmap: [], comments: [], complete: true, title: 'x'.repeat(size) });
const tl = (used: number): TlEntry => ({ kind: 'unreadable', reason: 'r', t: Date.now(), used });

beforeEach(() => {
  fakeBrowser.reset();
  // Not in the fake: what Chrome does (sizes are key plus JSON). Read past the spies below.
  const raw = local.get.bind(local);
  vi.spyOn(local, 'getKeys').mockImplementation(async () => Object.keys(await raw(null)));
  vi.spyOn(local, 'getBytesInUse').mockImplementation(async (keys) => {
    const got = await raw(keys as string[]);
    return Object.entries(got).reduce((n, [k, v]) => n + k.length + JSON.stringify(v).length, 0);
  });
});
afterEach(() => vi.restoreAllMocks());

describe('F-01-AC12 reading a cache entry', () => {
  it('F-01-AC12 danmaku: a recent "used" is not rewritten; an old one is, once', async () => {
    const cache = new DanmakuCache(() => 1e9);
    await local.set({ [`${DANMAKU_CACHE_PREFIX}aaaaaaaaaaa`]: dm(Date.now() - 1000), [`${DANMAKU_CACHE_PREFIX}bbbbbbbbbbb`]: dm(Date.now() - USED_REFRESH_MS - 1000) });
    const set = vi.spyOn(local, 'set');
    await cache.get('aaaaaaaaaaa');
    await cache.get('aaaaaaaaaaa');
    expect(set).not.toHaveBeenCalled();
    await cache.get('bbbbbbbbbbb');
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('F-01-AC12 TL;DR: the same', async () => {
    const cache = new SummaryCache(async () => 1e9);
    await local.set({ [`${TLDR_CACHE_PREFIX}orig:aaaaaaaaaaa`]: tl(Date.now() - 1000), [`${TLDR_CACHE_PREFIX}orig:bbbbbbbbbbb`]: tl(Date.now() - USED_REFRESH_MS - 1000) });
    const set = vi.spyOn(local, 'set');
    await cache.get('aaaaaaaaaaa');
    expect(set).not.toHaveBeenCalled();
    await cache.get('bbbbbbbbbbb');
    expect(set).toHaveBeenCalledTimes(1);
  });
});

describe('F-01-AC12 trimming a cache', () => {
  it('F-01-AC12 danmaku: within the cap no value is read; over it the least recently used goes', async () => {
    let cap = 1e9;
    const cache = new DanmakuCache(() => cap);
    await local.set({ [`${DANMAKU_CACHE_PREFIX}old`]: dm(1, 500), [`${DANMAKU_CACHE_PREFIX}new`]: dm(2, 500) });
    const get = vi.spyOn(local, 'get');
    await cache.trim();
    expect(get).not.toHaveBeenCalled();
    cap = 800;
    await cache.trim();
    expect(get).not.toHaveBeenCalledWith(null);
    expect(Object.keys(await local.get(null))).toEqual([`${DANMAKU_CACHE_PREFIX}new`]);
  });

  it('F-01-AC12 TL;DR: within the cap only old-format keys go, without reading values', async () => {
    const cache = new SummaryCache(async () => 1e9);
    await local.set({ [`${TLDR_CACHE_PREFIX}orig:aaaaaaaaaaa`]: tl(1), [`${TLDR_CACHE_PREFIX}en:bbbbbbbbbbb`]: tl(1) });
    const get = vi.spyOn(local, 'get');
    await cache.trim();
    expect(get).not.toHaveBeenCalled();
    expect(Object.keys(await local.get(null))).toEqual([`${TLDR_CACHE_PREFIX}orig:aaaaaaaaaaa`]);
  });
});
