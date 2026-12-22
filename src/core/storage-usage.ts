// Storage categories and their usage (F-01-AC5). Each category owns a set
// of storage.local keys; anything unclaimed counts as "other".

import { REPORT_PREFIX } from '@/features/digest/types';
import { LOG_KEY } from './log';

export type StorageCategory = 'log' | 'tldrCache' | 'danmakuCache' | 'digest' | 'other';

export const TLDR_CACHE_PREFIX = 'tldr/cache/';
/** Comment danmaku: one key per video (F-12-AC15). */
export const DANMAKU_CACHE_PREFIX = 'danmaku/cache/';

/** Digest later (F-27); the audio itself is in IndexedDB. */
export const DIGEST_PREFIX = 'digest/';

export function categoryOf(key: string): StorageCategory {
  if (key === LOG_KEY) return 'log';
  if (key.startsWith(TLDR_CACHE_PREFIX)) return 'tldrCache';
  if (key.startsWith(DANMAKU_CACHE_PREFIX)) return 'danmakuCache';
  if (key.startsWith(DIGEST_PREFIX)) return 'digest';
  return 'other';
}

export interface CategoryUsage {
  bytes: number;
  /** Lines for the log, entries for the cache; absent where it means nothing. */
  count?: number;
}

export interface StorageUsage {
  total: number;
  byCategory: Record<StorageCategory, CategoryUsage>;
}

export function groupKeys(keys: string[]): Record<StorageCategory, string[]> {
  const out: Record<StorageCategory, string[]> = { log: [], tldrCache: [], danmakuCache: [], digest: [], other: [] };
  for (const k of keys) out[categoryOf(k)].push(k);
  return out;
}

/** A cache's "last used" time is rewritten at most this often: each rewrite copies the whole entry (F-01-AC12). */
export const USED_REFRESH_MS = 6 * 60 * 60 * 1000;

/**
 * F-01-AC12: the keys under a prefix and their size, without reading their
 * values (a cache can be megabytes). Falls back to reading all where the
 * browser lacks getKeys / getBytesInUse.
 */
export async function keysWithPrefix(prefix: string): Promise<{ keys: string[]; bytes: number }> {
  const local = browser.storage.local;
  try {
    const keys = (await local.getKeys()).filter((k) => k.startsWith(prefix));
    return { keys, bytes: keys.length ? await local.getBytesInUse(keys) : 0 };
  } catch {
    const all = await local.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith(prefix));
    return { keys, bytes: keys.reduce((n, k) => n + k.length + JSON.stringify(all[k]).length, 0) };
  }
}

export async function getStorageUsage(): Promise<StorageUsage> {
  const all = await browser.storage.local.get(null);
  const groups = groupKeys(Object.keys(all));
  const bytes = async (keys: string[]) => (keys.length ? browser.storage.local.getBytesInUse(keys) : 0);
  const log = all[LOG_KEY];
  const reports = groups.digest.filter((k) => k.startsWith(REPORT_PREFIX)).map((k) => all[k] as { audio?: { bytes?: number } });
  const audio = reports.reduce((n, r) => n + (r.audio?.bytes ?? 0), 0);
  return {
    total: (await browser.storage.local.getBytesInUse(null)) + audio,
    byCategory: {
      log: { bytes: await bytes(groups.log), count: Array.isArray(log) ? log.length : 0 },
      tldrCache: { bytes: await bytes(groups.tldrCache), count: groups.tldrCache.length },
      danmakuCache: { bytes: await bytes(groups.danmakuCache), count: groups.danmakuCache.length },
      digest: { bytes: (await bytes(groups.digest)) + audio, count: reports.length },
      other: { bytes: await bytes(groups.other) },
    },
  };
}

export async function clearCategory(cat: Exclude<StorageCategory, 'other' | 'log' | 'digest'>): Promise<void> {
  const all = await browser.storage.local.get(null);
  const keys = groupKeys(Object.keys(all))[cat];
  if (keys.length) await browser.storage.local.remove(keys);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
