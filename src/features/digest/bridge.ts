// window.postMessage between the digest feature's page script and its content
// script; its own tag, so it never meets the queue's (F-27).

import type { Identity } from '@/features/queue/profiles';
import type { VideoInfo } from './types';

export const TAG = 'ytpp-digest';

export interface PageRpc {
  identity(): Promise<Identity>;
  createList(title: string): Promise<string>;
  readList(id: string): Promise<{ exists: boolean; items: VideoInfo[] }>;
  addToList(id: string, videoId: string): Promise<{ ok: boolean; error?: string }>;
  /** Those no longer in it are left out silently. */
  removeFromList(id: string, videoIds: string[]): Promise<{ ok: boolean; error?: string }>;
  /** The menu entry's text; '' takes it out. */
  setLabel(label: string): Promise<void>;
}

export type ToMain = { tag: typeof TAG; dir: 'toMain'; id: number; method: keyof PageRpc; args: unknown[] };
export type ToIso =
  | { tag: typeof TAG; dir: 'toIso'; id: number; ok: boolean; result?: unknown; error?: string }
  | { tag: typeof TAG; dir: 'toIso'; event: 'add'; videoId: string }
  | { tag: typeof TAG; dir: 'toIso'; event: 'ready' };

const ours = (d: unknown, dir: string) => (d as { tag?: unknown } | null)?.tag === TAG && (d as { dir?: unknown }).dir === dir;
export const isToMain = (d: unknown): d is ToMain => ours(d, 'toMain');
export const isToIso = (d: unknown): d is ToIso => ours(d, 'toIso');

/** Content script side. */
export function connect(onAdd: (videoId: string) => void, onReady: () => void, timeoutMs = 20_000): PageRpc {
  let seq = 0;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  window.addEventListener('message', (e) => {
    if (e.source !== window || !isToIso(e.data)) return;
    const d = e.data;
    if ('event' in d) return d.event === 'add' ? onAdd(d.videoId) : onReady();
    const p = pending.get(d.id);
    pending.delete(d.id);
    if (d.ok) p?.resolve(d.result);
    else p?.reject(new Error(d.error));
  });
  return new Proxy({} as PageRpc, {
    get: (_t, method: keyof PageRpc) => (...args: unknown[]) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      window.postMessage({ tag: TAG, dir: 'toMain', id, method, args } satisfies ToMain, location.origin);
      setTimeout(() => pending.delete(id) && reject(new Error(`${method}: no answer from the page script`)), timeoutMs);
    }),
  });
}
