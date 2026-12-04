// SummaryCache (F-03-AC11) in chrome.storage.local, one key per video
// (`tldr/cache/orig:<videoId>`). Summaries are in the video's own language
// (F-04), so the extension's language is not part of the key.

import { keysWithPrefix, TLDR_CACHE_PREFIX, USED_REFRESH_MS } from '@/core/storage-usage';
import { evict, fresh, type CacheEntry } from './cache-rules';

/** "orig" = the video's own language. Other keys are older formats (`<videoId>`, `<en|zh>:<videoId>`) and get dropped. */
const KEY_PREFIX = `${TLDR_CACHE_PREFIX}orig:`;

export class SummaryCache {
  private writes = 0;
  constructor(private maxBytes: () => Promise<number>) {}

  private key(videoId: string): string {
    return `${KEY_PREFIX}${videoId}`;
  }

  async get(videoId: string): Promise<CacheEntry | undefined> {
    const k = this.key(videoId);
    const now = Date.now();
    const e = fresh((await browser.storage.local.get(k))[k] as CacheEntry | undefined, now);
    // Not on every read: each rewrite copies the whole entry (F-01-AC12).
    if (e && now - e.used > USED_REFRESH_MS) void browser.storage.local.set({ [k]: { ...e, used: now } });
    return e;
  }

  async getMany(videoIds: string[]): Promise<Record<string, CacheEntry>> {
    if (!videoIds.length) return {};
    const got = await browser.storage.local.get(videoIds.map((id) => this.key(id)));
    const now = Date.now();
    const out: Record<string, CacheEntry> = {};
    for (const id of videoIds) {
      const e = fresh(got[this.key(id)] as CacheEntry | undefined, now);
      if (e) out[id] = e;
    }
    return out;
  }

  async set(videoId: string, e: CacheEntry): Promise<void> {
    await browser.storage.local.set({ [this.key(videoId)]: e });
    if (++this.writes % 10 === 1) await this.trim();
  }

  async remove(videoId: string): Promise<void> {
    await browser.storage.local.remove(this.key(videoId));
  }

  /** LRU down to the configured size (also called when the limit changes); entries are read only when over it (F-01-AC12). */
  async trim(): Promise<void> {
    const { keys, bytes } = await keysWithPrefix(TLDR_CACHE_PREFIX);
    const legacy = keys.filter((k) => !k.startsWith(KEY_PREFIX)); // older key formats, never read again
    const max = await this.maxBytes();
    let drop = legacy;
    if (bytes > max) {
      const current = keys.filter((k) => k.startsWith(KEY_PREFIX));
      const entries = (current.length ? await browser.storage.local.get(current) : {}) as Record<string, CacheEntry>;
      drop = [...legacy, ...evict(entries, max)];
    }
    if (drop.length) await browser.storage.local.remove(drop);
  }
}
