// Finds video thumbnails, filters out Shorts and live/upcoming, and reports
// which are on screen (F-03-AC1, F-03 VisibilityTracker).

import { BADGES, ITEM, LINK, LIVEISH, SHORTS, THUMB, TITLE } from './selectors';

export interface Found { el: Element; thumb: HTMLElement; videoId: string; title: string }

export function videoIdOf(el: Element): string | undefined {
  const a = el.querySelector<HTMLAnchorElement>(LINK);
  if (!a) return undefined;
  try {
    const u = new URL(a.href, location.origin);
    if (u.pathname.startsWith('/shorts/')) return undefined;
    const v = u.searchParams.get('v');
    return v && /^[\w-]{11}$/.test(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

export function inspect(el: Element): Found | undefined {
  if (el.closest(SHORTS) || el.querySelector(SHORTS)) return undefined;
  const videoId = videoIdOf(el);
  const thumb = el.querySelector<HTMLElement>(THUMB);
  if (!videoId || !thumb) return undefined;
  for (const b of thumb.querySelectorAll(BADGES)) {
    if (LIVEISH.test(b.textContent ?? '') || /live|upcoming/i.test((b as HTMLElement).className ?? '')) return undefined;
  }
  const t = el.querySelector(TITLE);
  const title = (t?.getAttribute('title') ?? t?.textContent ?? '').trim();
  return { el, thumb, videoId, title };
}

export function scan(root: ParentNode = document): Found[] {
  const out: Found[] = [];
  for (const el of root.querySelectorAll(ITEM)) {
    // Nested matches (e.g. a lockup inside a renderer): keep the innermost.
    if (el.querySelector(ITEM)) continue;
    const f = inspect(el);
    if (f) out.push(f);
  }
  return out;
}

/** Changes in here never add, remove or re-point a thumbnail: the player ticks its clock many times a second (F-01-AC10). */
const IGNORE = '#movie_player, ytd-miniplayer, #masthead-container';
/** Our own elements (icons, tooltips, the floater) end in the same tree. */
const ours = (n: Node) => n instanceof Element && n.tagName.startsWith('YTPP-');

/** The item `n` is in (itself included), and with `inside`, the items inside it. */
function itemsAround(n: Node, out: Set<Element>, inside: boolean): void {
  const el = n instanceof Element ? n : n.parentElement;
  if (!el) return;
  const up = el.closest(ITEM);
  if (up) out.add(up);
  if (inside && n instanceof Element) for (const d of n.querySelectorAll(ITEM)) out.add(d);
}

/**
 * F-01-AC11: the items a batch of DOM changes touched, innermost only, so the
 * scan handles what is new instead of the whole page. `removed`: something
 * left the page (icons of gone items to drop).
 */
export function touchedItems(records: MutationRecord[]): { items: Element[]; removed: boolean } {
  const found = new Set<Element>();
  let removed = false;
  for (const r of records) {
    const target = r.target instanceof Element ? r.target : r.target.parentElement;
    if (!target || ours(target) || target.closest(IGNORE)) continue;
    if (r.type === 'attributes') {
      itemsAround(target, found, false);
      continue;
    }
    if (r.removedNodes.length) removed = true;
    const added = [...r.addedNodes].filter((n) => !ours(n) && n.nodeType !== Node.COMMENT_NODE);
    if (!added.length) continue;
    itemsAround(target, found, false);
    for (const n of added) itemsAround(n, found, true);
  }
  return { items: [...found].filter((el) => el.isConnected && !el.querySelector(ITEM)), removed };
}

/** YouTube's hover preview: drawn over the thumbnail, outside the item. */
export const PREVIEW = '#video-preview';

/**
 * F-01-AC11: the item under the pointer without measuring every thumbnail.
 * Over an item: that one. Over the hover preview, which is not inside the item:
 * what lies under it at that point. Elsewhere: none.
 */
export function itemUnder(target: Element | null, x: number, y: number, isItem: (el: Element) => boolean, doc: Document = document): Element | undefined {
  const own = target?.closest(ITEM);
  if (own) return isItem(own) ? own : undefined;
  if (!target?.closest(PREVIEW)) return undefined;
  for (const el of doc.elementsFromPoint(x, y)) {
    const it = el.closest(ITEM);
    if (it && isItem(it)) return it;
  }
  return undefined;
}
