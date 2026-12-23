// F-26, isolated side: the compact home page's style, the per-row count, and
// which card the mouse is over. The page side (home-main.ts) reads the html
// attributes set here.

import { injectStyle } from '@/core/dom';
import type { HomeSettings } from '@/core/settings';
import { HOME_ATTR, HOME_GUIDE_ATTR, HOME_SOUND_ATTR, HOME_HOVER_ATTR, HOME_SHOWN, homeCss, HOVER_TAG, PER_ROW_VAR, perRowFor, rowOrder, type RowKind } from './home-core';

const STYLE_ID = 'ytpp-home';
const GRID = `${HOME_SHOWN} ytd-rich-grid-renderer`;
const ITEM = 'ytd-rich-item-renderer';
/** What the home grid holds, shown or not. */
const HOME_CELLS = 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer > #contents > *';
/** YouTube's hover preview sits outside the card, over its thumbnail. */
const PREVIEW = '#video-preview';
const THUMB = 'a.ytLockupViewModelContentImage, yt-thumbnail-view-model';
const TITLE = '.ytLockupMetadataViewModelTitle';
const MENU = '.ytLockupMetadataViewModelMenuButton button';
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Three vertical dots, like YouTube's ⋮. */
const DOTS = 'M12 16.5a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm0-6a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm0-6a1.5 1.5 0 110 3 1.5 1.5 0 010-3z';

/**
 * F-26-AC4: the hovered card's title and ⋮ over the top of its thumbnail.
 * Our own element, outside the grid: YouTube's preview covers everything in the card.
 */
function hoverOverlay(): { el: HTMLElement; show(card: Element | null): void; place(): void } {
  const el = document.createElement(HOVER_TAG);
  el.hidden = true;
  const title = document.createElement('div');
  title.className = 'title';
  const btn = document.createElement('button');
  btn.type = 'button';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', DOTS);
  svg.append(path);
  btn.append(svg);
  el.append(title, btn);
  let card: Element | null = null;
  // YouTube's own ⋮ sits right under ours, so its menu opens here.
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    card?.querySelector<HTMLElement>(MENU)?.click();
  });
  const place = () => {
    const thumb = card?.querySelector(THUMB);
    const r = thumb?.getBoundingClientRect();
    if (!r?.width) {
      el.hidden = true;
      return;
    }
    el.style.left = `${r.left + scrollX}px`;
    el.style.top = `${r.top + scrollY}px`;
    el.style.width = `${r.width}px`;
    el.hidden = false;
    if (!el.isConnected) document.body.append(el);
  };
  return {
    el,
    place,
    show(next) {
      card = next;
      if (!card) {
        el.hidden = true;
        return;
      }
      title.textContent = card.querySelector(TITLE)?.textContent?.trim() ?? '';
      const real = card.querySelector(MENU);
      btn.setAttribute('aria-label', real?.getAttribute('aria-label') ?? 'More actions');
      if (!el.isConnected) document.body.append(el);
      place();
    },
  };
}

export interface HomeLayout {
  /** undefined: off, YouTube's own home page. */
  apply(s: HomeSettings | undefined): void;
}

export function homeLayout(): HomeLayout {
  let cur: HomeSettings | undefined;
  let removeStyle: (() => void) | undefined;
  let grid: Element | null = null;
  let hovered: Element | null = null;
  const html = document.documentElement;
  const overlay = hoverOverlay();

  let perRow = 0;
  /** F-26-AC9, see rowOrder. */
  function fillRows(): void {
    const cells = [...(grid?.querySelector(':scope > #contents')?.children ?? [])] as HTMLElement[];
    const kinds = cells.map((c): RowKind => {
      if (getComputedStyle(c).display === 'none') return 'gone';
      if (c.localName === ITEM) return 'card';
      return c.localName === 'ytd-continuation-item-renderer' ? 'tail' : 'break';
    });
    rowOrder(kinds, perRow).forEach((n, i) => {
      if (cells[i]!.style.order !== String(n)) cells[i]!.style.order = String(n);
    });
  }
  let fillQueued = false;
  const fillSoon = () => {
    if (fillQueued) return;
    fillQueued = true;
    requestAnimationFrame(() => {
      fillQueued = false;
      if (cur) fillRows();
    });
  };
  const cellObs = new MutationObserver(fillSoon);
  /** Not only `grid`: it is turned off with the home page hidden too, and YouTube shows the same cards again. */
  const unfill = () => {
    cellObs.disconnect();
    for (const c of document.querySelectorAll<HTMLElement>(HOME_CELLS)) c.style.removeProperty('order');
  };

  const sizeObs = new ResizeObserver(() => syncPerRow());
  function syncPerRow(): void {
    if (!cur) return;
    const w = grid?.clientWidth ?? 0;
    perRow = perRowFor(cur, w ? w - cur.gap : innerWidth);
    html.style.setProperty(PER_ROW_VAR, String(perRow));
    fillSoon();
  }
  // The grid comes and goes with navigation; watch the one on screen. The
  // whole document is watched only until it shows up (F-01-AC10); a page
  // change looks again.
  let watching = false;
  function findGrid(): void {
    const g = document.querySelector(GRID);
    if (g !== grid) {
      if (grid) sizeObs.unobserve(grid);
      cellObs.disconnect();
      grid = g;
      if (grid) sizeObs.observe(grid);
      const contents = grid?.querySelector(':scope > #contents');
      if (contents) cellObs.observe(contents, { childList: true });
      syncPerRow();
    }
    const want = !!cur && location.pathname === '/' && !grid?.isConnected;
    if (want === watching) return;
    watching = want;
    if (want) domObs.observe(document.documentElement, { childList: true, subtree: true });
    else domObs.disconnect();
  }
  let queued = false;
  const domObs = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      findGrid();
    });
  });

  function hover(next: Element | null): void {
    if (next === hovered) return;
    hovered?.removeAttribute(HOME_HOVER_ATTR);
    hovered = next;
    hovered?.setAttribute(HOME_HOVER_ATTR, '');
    overlay.show(cur && !cur.title ? hovered : null);
  }
  // F-26-AC4: the card stays "hovered" while the mouse is over YouTube's preview
  // of it (the preview is not inside the card, so :hover would end there).
  const onOver = (e: Event) => {
    const t = e.target as Element | null;
    if (!t?.closest) return;
    if (t.closest(PREVIEW) || t.closest(HOVER_TAG)) return;
    hover(t.closest(`${GRID} ${ITEM}`));
  };
  const onNavigate = () => {
    hover(null);
    findGrid();
  };
  const onResize = () => overlay.place();

  return {
    apply(s) {
      if (!s) {
        if (!cur) return;
        cur = undefined;
        removeStyle?.();
        removeStyle = undefined;
        html.removeAttribute(HOME_ATTR);
        html.removeAttribute(HOME_GUIDE_ATTR);
        html.removeAttribute(HOME_SOUND_ATTR);
        html.style.removeProperty(PER_ROW_VAR);
        domObs.disconnect();
        watching = false;
        sizeObs.disconnect();
        unfill();
        grid = null;
        hover(null);
        overlay.el.remove();
        document.removeEventListener('mouseover', onOver, true);
        document.removeEventListener('yt-navigate-finish', onNavigate);
        window.removeEventListener('resize', onResize);
        return;
      }
      const first = !cur;
      cur = s;
      removeStyle = injectStyle(STYLE_ID, homeCss(s));
      html.setAttribute(HOME_ATTR, '');
      html.toggleAttribute(HOME_GUIDE_ATTR, s.hideGuide);
      html.toggleAttribute(HOME_SOUND_ATTR, s.sound);
      if (first) {
        document.addEventListener('mouseover', onOver, true);
        document.addEventListener('yt-navigate-finish', onNavigate);
        window.addEventListener('resize', onResize);
      }
      findGrid();
      syncPerRow();
      // The title switch may have changed under the mouse.
      const h = hovered;
      hovered = null;
      hover(h);
    },
  };
}
