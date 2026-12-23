// MAIN world side of Digest later (F-27): the entry in the official ⋮ menus and
// the playlist calls. Never break the page: every handler swallows its own errors.

import { playlistRows, type ListAction } from '@/features/queue/core';
import * as it from '@/features/queue/innertube';
import { closeMenus, sheetItems, sheetOf } from '@/features/queue/page-menus';
import { isToMain, TAG, type PageRpc, type ToIso } from './bridge';
import { digestIcon } from './icon';
import { addOf, menuVideo, withAdd } from './menu';
import type { VideoInfo } from './types';

type AnyEl = HTMLElement & Record<string, unknown>;

const post = (m: Record<string, unknown>) => window.postMessage({ tag: TAG, dir: 'toIso', ...m } as ToIso, location.origin);

let label = '';
let last = { videoId: '', at: 0 };

function chose(videoId: string): void {
  // The old menu fires the selection twice (the item, then its menu).
  if (videoId === last.videoId && Date.now() - last.at < 1000) return;
  last = { videoId, at: Date.now() };
  post({ event: 'add', videoId });
}

/** About to open a new-style ⋮: the page reads this very array when it does. */
function prime(e: Event): void {
  for (const n of e.composedPath()) {
    if (!(n instanceof HTMLElement) || n === document.body) return;
    const items = sheetOf((n as AnyEl).data);
    if (!items) continue;
    items.splice(0, items.length, ...withAdd(items, label));
    return;
  }
}

function onClick(e: Event): void {
  try {
    const item = e.composedPath().find((n) => n instanceof Element && n.tagName === 'YT-LIST-ITEM-VIEW-MODEL') as Element | undefined;
    if (!item?.closest('ytd-popup-container')) return prime(e);
    const items = sheetItems(item);
    if (!items) return;
    const all = [...(item.parentElement?.closest('yt-list-view-model, yt-sheet-view-model') ?? document).querySelectorAll('yt-list-item-view-model')];
    const mine = items.find((x) => addOf(x));
    if (!mine) return;
    const title = (mine.listItemViewModel as { title?: { content?: string } }).title?.content;
    if (items[all.indexOf(item)] !== mine && item.textContent?.trim() !== title) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    closeMenus();
    chose(addOf(mine)!);
  } catch {
    // leave it to the page
  }
}

function onOpened(e: Event): void {
  try {
    const dd = e.target as AnyEl | null;
    if (dd?.tagName !== 'TP-YT-IRON-DROPDOWN' || !dd.opened) return;
    const popup = dd.querySelector<AnyEl>('ytd-menu-popup-renderer');
    const data = popup?.data as { items?: unknown[] } | undefined;
    if (!popup || !Array.isArray(data?.items)) return;
    const items = withAdd(data.items, label);
    if (items.length !== data.items.length || items.some((x, i) => addOf(x) !== addOf(data.items![i]))) popup.data = { ...data, items };
  } catch {
    // the menu stays as YouTube made it
  }
}

function onAction(e: Event): void {
  try {
    const d = (e as CustomEvent).detail as { actionName?: string; args?: { serviceEndpoint?: unknown }[] } | undefined;
    if (d?.actionName !== 'yt-menu-service-item-selected-action') return;
    const videoId = addOf({ menuServiceItemRenderer: d.args?.[0] });
    if (!videoId) return;
    e.stopImmediatePropagation();
    closeMenus();
    chose(videoId);
  } catch {
    // leave it to the page
  }
}

const MARK = 'data-ytpp-digest-icon';
const markedIcon = () => {
  const icon = digestIcon();
  icon.setAttribute(MARK, '');
  return icon;
};
/** Our icon in our entry; YouTube reuses the rows for other menus, so also out of any other. */
function drawIcons(): void {
  for (const row of document.querySelectorAll('ytd-popup-container yt-list-item-view-model, ytd-popup-container ytd-menu-service-item-renderer')) {
    const mine = !!label && (row.querySelector('.ytListItemViewModelTitle, yt-formatted-string') ?? row).textContent?.trim() === label;
    const drawn = row.querySelector(`[${MARK}]`);
    if (!mine) drawn?.remove();
    else if (!drawn) {
      row.querySelector('.ytListItemViewModelImageContainer, yt-icon')?.append(markedIcon());
    }
  }
}

const ROW = 'data-ytpp-digest-row';
/**
 * Pressed right after the page loads, ⋮ has no data yet for prime() to add to
 * (measured 2026-12-22): once such a menu is up, put a row of our own in it.
 */
function addMissingRow(): void {
  for (const list of document.querySelectorAll('ytd-popup-container yt-list-view-model')) {
    const rows = [...list.querySelectorAll('yt-list-item-view-model')];
    const titles = rows.map((r) => r.querySelector('.ytListItemViewModelTitle')?.textContent?.trim());
    const added = list.querySelector(`[${ROW}]`);
    const videoId = label && rows[0] && !titles.includes(label) ? menuVideo(sheetItems(rows[0]) ?? []) : undefined;
    if (added?.getAttribute(ROW) === videoId) continue;
    added?.remove();
    if (!videoId) continue;
    const queue = rows[Math.max(0, (sheetItems(rows[0]!) ?? []).findIndex((x) => menuVideo([x])))]!;
    // Not a copy of the element itself, which would come up empty; what is in it is plain.
    const row = document.createElement('div');
    row.className = queue.className;
    row.setAttribute(ROW, videoId);
    row.append(...[...queue.childNodes].map((n) => n.cloneNode(true)));
    row.querySelector('.ytListItemViewModelTitle')!.textContent = label;
    row.querySelector('.ytListItemViewModelImageContainer')?.replaceChildren(markedIcon());
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMenus();
      chose(videoId);
    });
    queue.after(row);
  }
}

function watchMenus(): void {
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      try {
        drawIcons();
        addMissingRow();
      } catch {
        // cosmetic
      }
    });
  };
  const menus = new MutationObserver(later);
  const attach = () => {
    const box = document.querySelector('ytd-popup-container');
    if (box) menus.observe(box, { childList: true, subtree: true, characterData: true });
    return !!box;
  };
  if (attach()) return;
  const finder = new MutationObserver(() => attach() && finder.disconnect());
  finder.observe(document.documentElement, { childList: true, subtree: true });
}

const text = (t: unknown): string | undefined => {
  const x = t as { simpleText?: string; runs?: { text?: string }[] } | undefined;
  return x?.simpleText ?? (x?.runs?.map((r) => r.text ?? '').join('') || undefined);
};

export function videosOf(rows: unknown[]): VideoInfo[] {
  return rows.flatMap((row) => {
    const r = (row as { playlistVideoRenderer?: Record<string, unknown> } | null)?.playlistVideoRenderer;
    if (typeof r?.videoId !== 'string' || typeof r.setVideoId !== 'string') return [];
    return [{ videoId: r.videoId, title: text(r.title) ?? '', channel: text(r.shortBylineText), length: text(r.lengthText) }];
  });
}

async function readList(id: string): Promise<{ exists: boolean; items: VideoInfo[] }> {
  // Whether it is there at all is the queue's own check; its rows lack the titles.
  const first = await it.call('browse', { browseId: `VL${id}` }).catch((e) => {
    if (e instanceof it.InnerTubeError && (e.status === 404 || e.status === 400)) return undefined;
    throw e;
  });
  if (!first) return { exists: false, items: [] };
  let page = playlistRows(first);
  const items = videosOf(page.rows);
  if (!items.length && !(await it.readPlaylist(id)).exists) return { exists: false, items: [] };
  for (let i = 0; page.token && i < 20; i++) {
    page = playlistRows(await it.call('browse', { continuation: page.token }));
    items.push(...videosOf(page.rows));
  }
  return { exists: true, items };
}

const methods: { [K in keyof PageRpc]: (...a: Parameters<PageRpc[K]>) => unknown } = {
  identity: it.identity,
  createList: it.createPrivatePlaylist,
  readList,
  addToList: (id, videoId) => it.editPlaylist(id, [{ action: 'ACTION_ADD_VIDEO', addedVideoId: videoId, dedupeOption: 'DEDUPE_OPTION_SKIP' } as ListAction]),
  removeFromList: async (id, videoIds) => {
    const list = await it.readPlaylist(id);
    const actions = list.items.filter((i) => videoIds.includes(i.videoId)).map((i): ListAction => ({ action: 'ACTION_REMOVE_VIDEO', setVideoId: i.setVideoId }));
    return actions.length ? it.editPlaylist(id, actions) : { ok: true };
  },
  setLabel: (l) => {
    label = l;
  },
};

export function startDigestMain(): void {
  const primeSafely = (e: Event) => {
    try {
      prime(e);
    } catch {
      // the menu stays as YouTube made it
    }
  };
  document.addEventListener('pointerdown', primeSafely, true);
  document.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && primeSafely(e), true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('opened-changed', onOpened, true);
  document.addEventListener('yt-action', onAction, true);
  watchMenus();
  window.addEventListener('message', async (e) => {
    if (e.source !== window || !isToMain(e.data)) return;
    const { id, method, args } = e.data;
    try {
      if (!Object.hasOwn(methods, method)) throw new Error(`unknown method ${method}`);
      post({ id, ok: true, result: await (methods[method] as (...a: unknown[]) => unknown)(...args) });
    } catch (err) {
      post({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
  post({ event: 'ready' });
}
