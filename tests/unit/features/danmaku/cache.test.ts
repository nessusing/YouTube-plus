import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { type CacheEntry, DanmakuCache } from '@/features/danmaku/cache';
import { comment } from './helpers';

beforeEach(() => {
  fakeBrowser.reset();
  Object.assign(fakeBrowser.storage.local, { getKeys: async () => Object.keys(await fakeBrowser.storage.local.get(null)), getBytesInUse: async () => 0 });
});

const entry: CacheEntry = { t: 1, used: 1, total: 0, heatmap: [], comments: [], complete: true };
const mine = (id: string) => ({ ...comment('text ' + id, { id }), mine: true });

describe('our own danmaku in the cache', () => {
  it('F-21-AC3 a late save of an older session does not drop one posted since', async () => {
    const cache = new DanmakuCache(() => 1e6);
    await cache.set('v', { ...entry, mine: [mine('a')] });
    await cache.addMine('v', mine('b'));
    await cache.set('v', { ...entry, mine: [mine('a')] });
    await cache.set('v', entry);
    expect((await cache.get('v'))!.mine!.map((c) => c.id)).toEqual(['a', 'b']);
  });
});
