// F-24: the watch page's recommendations scroll themselves.
// The right column becomes a window-high sticky box; the recommendations in it
// (#related) scroll on their own, under whatever sits above them (playlist,
// queue, chat: F-24-AC7) and with the filter chips pinned at the top. Only in
// the two-column layout: theater mode and narrow windows are left alone (F-24-AC6).

import type { Toggleable } from '@/core/dom';
import { injectStyle } from '@/core/dom';
import type { Logger } from '@/core/log';
import { ScrollPlan, pointerInBox, type Point } from './related-scroll-core';

const STYLE_ID = 'ytpp-related-scroll';
const FADE_MS = 300;
/** Spare page height below the left column so the page can always scroll (comments load on scroll). */
export const SCROLL_SLACK_PX = 40;

/** The layout we take over; anything else keeps YouTube's own. */
const FLEXY = 'ytd-watch-flexy[is-two-columns_]:not([theater]):not([fullscreen])';
export const RELATED_SCROLL_SEL = {
  box: 'ytd-watch-flexy #secondary-inner > #related',
  secondary: 'ytd-watch-flexy #secondary',
  chip: 'yt-chip-cloud-chip-renderer',
  continuation: 'ytd-continuation-item-renderer',
  showMore: '#show-more-container button',
  /** An open ⋮ menu or other popup: its item must not scroll away under it. */
  popup: 'ytd-popup-container tp-yt-iron-dropdown',
  /** The inline video preview that plays over a hovered thumbnail. */
  preview: 'ytd-video-preview',
} as const;

const CSS = `
${FLEXY} #secondary {
  position: sticky;
  top: var(--ytd-masthead-height, 56px);
  align-self: flex-start;
  box-sizing: border-box;
  height: calc(100vh - var(--ytd-masthead-height, 56px));
  padding-bottom: 0;
}
/* The right column is now window-high, so a short video (little below the player)
   leaves a page that cannot scroll, and YouTube only starts the comments on a real
   scroll. A little spare height on the left column keeps the page scrollable. It
   sits below the content, so the player and the first screen do not move. */
${FLEXY} #primary {
  box-sizing: border-box;
  min-height: calc(100vh - var(--ytd-masthead-height, 56px) + ${SCROLL_SLACK_PX}px);
}
${FLEXY} #secondary-inner {
  height: 100%;
  display: flex;
  flex-direction: column;
}
${FLEXY} #secondary-inner > * { flex: none; }
${FLEXY} #secondary-inner > #related {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  /* No scrollbar of its own (user, 2026-11-30); the wheel still scrolls it. */
  scrollbar-width: none;
}
${FLEXY} #secondary-inner > #related::-webkit-scrollbar { display: none; }
${FLEXY} #related ytd-item-section-renderer > #header {
  position: sticky;
  top: 0;
  z-index: 3;
  background: var(--ytpp-page-bg, transparent);
}`;

/**
 * The pinned chips need the page's own background (light or dark theme);
 * YouTube no longer has a CSS variable for it, so it is read from ytd-app.
 */
const BG_VAR = '--ytpp-page-bg';
function syncBackground(): void {
  const app = document.querySelector('ytd-app');
  const bg = app ? getComputedStyle(app).backgroundColor : '';
  if (bg && bg !== 'rgba(0, 0, 0, 0)') document.documentElement.style.setProperty(BG_VAR, bg);
}

/** How often it checks while not moving the list (F-01-AC10). */
export const IDLE_MS = 250;

export interface RelatedScroll extends Toggleable {
  setSpeed(pxPerSec: number): void;
}

export function relatedScroll(log: Logger): RelatedScroll {
  let speed = 30;
  let plan: ScrollPlan | undefined;
  let raf = 0;
  let removeStyle: (() => void) | undefined;
  let fading = false;
  let clickedMore = false;
  // The theme is the html[dark] attribute.
  const themeWatch = new MutationObserver(() => syncBackground());

  const box = () => document.querySelector<HTMLElement>(RELATED_SCROLL_SEL.box);

  /** Ours to scroll: the watch page, laid out in two columns, on screen. */
  const active = (b: HTMLElement | null): b is HTMLElement =>
    !!b && location.pathname === '/watch' && b.clientHeight > 0 && getComputedStyle(b).overflowY === 'auto';

  /** Where the mouse last was; null once it left the page (F-24-AC3). */
  let pointer: Point | null = null;
  const onMove = (e: MouseEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
  };
  const onOut = (e: MouseEvent) => {
    if (!e.relatedTarget) pointer = null;
  };
  const hovered = () => {
    const sec = document.querySelector(RELATED_SCROLL_SEL.secondary);
    return !!sec && (sec.matches(':hover') || pointerInBox(pointer, sec.getBoundingClientRect()));
  };

  const onWheel = (e: WheelEvent) => {
    if (!(e.target as Element | null)?.closest?.(RELATED_SCROLL_SEL.preview)) return;
    onMove(e);
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    const b = box();
    const sec = document.querySelector(RELATED_SCROLL_SEL.secondary);
    if (!active(b) || !sec || !pointerInBox(pointer, sec.getBoundingClientRect())) return;
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? b.clientHeight
      : e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 40 : 1;
    b.scrollTop += e.deltaY * unit;
    e.preventDefault();
  };

  const popupOpen = () =>
    [...document.querySelectorAll<HTMLElement>(RELATED_SCROLL_SEL.popup)].some((d) => d.style.display !== 'none' && d.getAttribute('aria-hidden') !== 'true');

  const toTop = () => {
    const b = box();
    if (b) b.scrollTop = 0;
    plan?.reset();
    clickedMore = false;
    wake();
  };

  const loop = (b: HTMLElement) => {
    fading = true;
    b.style.transition = `opacity ${FADE_MS}ms`;
    b.style.opacity = '0';
    setTimeout(() => {
      b.scrollTop = 0;
      plan?.reset();
      clickedMore = false;
      b.style.opacity = '';
      setTimeout(() => {
        b.style.transition = '';
        fading = false;
        wake();
      }, FADE_MS);
    }, FADE_MS);
  };

  /**
   * F-01-AC10: every frame only while it is moving the list; off the watch
   * page, hovered, a menu open, fading or waiting at the end: a check this often.
   */
  let idle: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    raf = 0;
    idle = undefined;
    if (!plan) return;
    if (step(performance.now())) raf = requestAnimationFrame(run);
    else idle = setTimeout(run, IDLE_MS);
  };
  const wake = () => {
    if (!plan || raf) return;
    clearTimeout(idle);
    idle = undefined;
    raf = requestAnimationFrame(run);
  };

  /** One step; true: it moved, step again next frame. */
  const step = (now: number): boolean => {
    if (!plan || fading) return false;
    const b = box();
    if (!active(b)) {
      plan.reset();
      return false;
    }
    // Hovered (F-24-AC3) or a menu open: hold still; the clock restarts after.
    if (hovered() || popupOpen()) {
      plan.reset();
      return false;
    }
    const more = b.querySelector<HTMLElement>(RELATED_SCROLL_SEL.showMore);
    const s = plan.tick({ top: b.scrollTop, height: b.scrollHeight, client: b.clientHeight, loading: !!b.querySelector(RELATED_SCROLL_SEL.continuation) }, now);
    if (s.kind === 'move') {
      b.scrollTop = s.top;
      return true;
    }
    if (s.kind === 'wait' && !clickedMore && more?.offsetParent) {
      // Some layouts stop at a "Show more" button instead of loading on scroll.
      clickedMore = true;
      more.click();
    } else if (s.kind === 'loop') {
      log.debug('related: back to the top');
      loop(b);
    }
    return false;
  };

  // Another filter chip (ours or YouTube's) or another video: start over (F-24-AC5).
  const onClick = (e: Event) => {
    const t = e.target as Element | null;
    if (t?.closest?.(`${RELATED_SCROLL_SEL.secondary} ${RELATED_SCROLL_SEL.chip}`)) toTop();
  };

  return {
    enable() {
      if (plan) return;
      plan = new ScrollPlan(speed);
      removeStyle = injectStyle(STYLE_ID, CSS);
      syncBackground();
      themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
      document.addEventListener('yt-navigate-finish', syncBackground);
      document.addEventListener('click', onClick, true);
      document.addEventListener('yt-navigate-finish', toTop);
      document.addEventListener('mouseleave', wake, true);
      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('mouseout', onOut, true);
      document.addEventListener('wheel', onWheel, { capture: true, passive: false });
      wake();
    },
    disable() {
      if (!plan) return;
      cancelAnimationFrame(raf);
      clearTimeout(idle);
      raf = 0;
      idle = undefined;
      document.removeEventListener('mouseleave', wake, true);
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('mouseout', onOut, true);
      document.removeEventListener('wheel', onWheel, true);
      pointer = null;
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('yt-navigate-finish', toTop);
      removeStyle?.();
      themeWatch.disconnect();
      document.removeEventListener('yt-navigate-finish', syncBackground);
      document.documentElement.style.removeProperty(BG_VAR);
      const b = box();
      if (b) b.style.opacity = b.style.transition = '';
      plan = removeStyle = undefined;
      fading = false;
    },
    setSpeed(v) {
      speed = v;
      plan?.setSpeed(v);
    },
  };
}
