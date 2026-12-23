// Danmaku cache (F-12-AC15): per video in storage.local, its own size
// cap (cache.mb), least recently used out first. Comments expire after
// cache.days; Gemini's placements outlive them, so after a refetch only new
// comments go to Gemini.

import { DANMAKU_CACHE_PREFIX, keysWithPrefix, USED_REFRESH_MS } from '@/core/storage-usage';
import type { Placement } from './ai';
import type { Comment, HeatSegment } from './comments';

export interface CacheEntry {
  /** When the comments were fetched. */
  t: number;
  used: number;
  /** Comment count from the header. */
  total: number;
  heatmap: HeatSegment[];
  /** As fetched, unfiltered, in YouTube's order. */
  comments: Comment[];
  /** Fetched up to the limit (or to the end); false: stopped early, fetch again. */
  complete: boolean;
  /** For the settings page preview (F-12-AC15); missing in older entries. */
  title?: string;
  duration?: number;
  /** Gemini's verdict per comment id (AI mode). */
  placements?: Record<string, Placement>;
  /** AI mode could not run for this video (e.g. "no_transcript"), with when. */
  aiFailed?: { reason: string; t: number };
  /** Danmaku this user posted from here (F-21-AC3): kept through refetches, which rarely bring them back. */
  mine?: Comment[];
}

/** Our own first, then the fetched ones that are not copies of them (same id, or same text: YouTube's read-back). */
export function withMine(fetched: Comment[], mine: Comment[]): Comment[] {
  if (!mine.length) return fetched;
  const ids = new Set(mine.map((c) => c.id));
  const texts = new Set(mine.map((c) => c.text));
  return [...mine, ...fetched.filter((c) => !ids.has(c.id) && !texts.has(c.text))];
}

const DAY_MS = 86_400_000;

/** Comments still fresh at `now`? */
export const isFresh = (e: Pick<CacheEntry, 't' | 'complete'>, now: number, days: number): boolean => e.complete && now - e.t < days * DAY_MS;

/** Keys to drop, least recently used first, until the rest fit in maxBytes. */
export function evictKeys(entries: { key: string; used: number; bytes: number }[], maxBytes: number): string[] {
  let total = entries.reduce((s, e) => s + e.bytes, 0);
  const drop: string[] = [];
  for (const e of [...entries].sort((a, b) => a.used - b.used)) {
    if (total <= maxBytes) break;
    drop.push(e.key);
    total -= e.bytes;
  }
  return drop;
}

const key = (videoId: string) => `${DANMAKU_CACHE_PREFIX}${videoId}`;

export class DanmakuCache {
  constructor(private maxBytes: () => number) {}

  /** The entry, fresh or not (see isFresh); marks it used (not on every read: F-01-AC12). */
  async get(videoId: string): Promise<CacheEntry | undefined> {
    const k = key(videoId);
    const e = (await browser.storage.local.get(k))[k] as CacheEntry | undefined;
    const now = Date.now();
    if (e && now - (e.used ?? 0) > USED_REFRESH_MS) void browser.storage.local.set({ [k]: { ...e, used: now } }).catch(() => {});
    return e;
  }

  async set(videoId: string, e: CacheEntry): Promise<void> {
    const k = key(videoId);
    const kept = ((await browser.storage.local.get(k))[k] as CacheEntry | undefined)?.mine ?? [];
    const own = new Map([...kept, ...(e.mine ?? [])].map((c) => [c.id, c]));
    await browser.storage.local.set({ [k]: { ...e, ...(own.size ? { mine: [...own.values()] } : {}), used: Date.now() } });
    await this.trim();
  }

  /** F-21-AC3: add a danmaku we posted to a video's entry (a stub, refetched later, when there is none). */
  async addMine(videoId: string, c: Comment): Promise<void> {
    const k = key(videoId);
    const e = (await browser.storage.local.get(k))[k] as CacheEntry | undefined;
    const now = Date.now();
    const base: CacheEntry = e ?? { t: 0, used: now, total: 0, heatmap: [], comments: [], complete: false };
    await this.set(videoId, { ...base, mine: [c] });
  }

  /** Least recently used out until it fits; entries are read only when it does not (F-01-AC12). */
  async trim(): Promise<void> {
    const { keys, bytes } = await keysWithPrefix(DANMAKU_CACHE_PREFIX);
    if (bytes <= this.maxBytes()) return;
    const all = await browser.storage.local.get(keys);
    const entries = Object.entries(all)
      .map(([k, v]) => ({ key: k, used: (v as CacheEntry).used ?? 0, bytes: k.length + JSON.stringify(v).length }));
    const drop = evictKeys(entries, this.maxBytes());
    if (drop.length) await browser.storage.local.remove(drop);
  }
}
