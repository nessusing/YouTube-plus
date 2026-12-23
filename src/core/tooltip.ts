// F-01-AC9: YouTube's page tooltip, drawn by us (values measured on the site,
// 2026-11-30), in place of the browser's own. For elements outside the player;
// inside it, use features/player/tooltip.ts.

import { PAGE_FONT } from './fonts';

export const TOOLTIP_TAG = 'ytpp-tooltip';
/** Between the element and its tooltip. */
const GAP = 16;
/** Kept clear of the window's edges. */
const EDGE = 8;
/** How often a showing one checks its element and text. */
const FOLLOW_MS = 200;

const CSS = `
div {
  box-sizing: border-box; width: max-content; max-width: min(320px, calc(100vw - ${2 * EDGE}px)); padding: 8px; border-radius: 4px;
  background: #616161; color: #fff; opacity: .9; font: 400 12px/18px ${PAGE_FONT};
  white-space: pre-line; overflow-wrap: anywhere; animation: in .15s ease;
}
@keyframes in { from { opacity: 0; } }
`;

interface Showing { anchor: Element; stop(): void }
let showing: Showing | undefined;

function hide(anchor?: Element): void {
  if (!showing || (anchor && showing.anchor !== anchor)) return;
  showing.stop();
  showing = undefined;
}

/** `outer` contains `el`, also from outside its shadow root. */
function holds(outer: Element, el: Element): boolean {
  for (let n: Node | null = el; n; n = n.parentNode ?? (n as Partial<ShadowRoot>).host ?? null) if (n === outer) return true;
  return false;
}

function show(anchor: Element, text: () => string): void {
  hide();
  if (!text()) return;
  const doc = anchor.ownerDocument;
  const win = doc.defaultView ?? window;
  const host = doc.createElement(TOOLTIP_TAG);
  host.style.cssText = 'all:initial;position:fixed;left:0;top:0;z-index:2400;pointer-events:none;';
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = CSS;
  const tip = doc.createElement('div');
  tip.setAttribute('role', 'tooltip');
  root.append(style, tip);

  const place = () => {
    const value = text();
    if (!anchor.isConnected || !value) return hide(anchor);
    if (tip.textContent !== value) tip.textContent = value;
    const r = anchor.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const below = r.bottom + GAP;
    const top = below + h > win.innerHeight - EDGE ? r.top - GAP - h : below;
    host.style.left = `${Math.round(Math.max(EDGE, Math.min(r.left + r.width / 2 - w / 2, win.innerWidth - EDGE - w)))}px`;
    host.style.top = `${Math.round(top)}px`;
  };
  const gone = () => hide();
  const onKey = (e: Event) => (e as KeyboardEvent).key === 'Escape' && hide();
  const timer = setInterval(place, FOLLOW_MS);
  // Only what carries the element along: the recommendations scroll by themselves all the time (F-24).
  const onScroll = (e: Event) => {
    if (!(e.target instanceof win.Element) || holds(e.target, anchor)) hide();
  };
  win.addEventListener('scroll', onScroll, true);
  win.addEventListener('wheel', gone, true);
  win.addEventListener('keydown', onKey, true);
  showing = {
    anchor,
    stop() {
      clearInterval(timer);
      win.removeEventListener('scroll', onScroll, true);
      win.removeEventListener('wheel', gone, true);
      win.removeEventListener('keydown', onKey, true);
      host.remove();
    },
  };
  // In fullscreen only what is inside the fullscreen element is drawn.
  (doc.fullscreenElement ?? doc.documentElement).append(host);
  place();
}

/**
 * Give `anchor` a tooltip. `text` is read when it shows and while it shows;
 * empty: none. The empty title keeps an ancestor's native tooltip away too.
 */
export function tooltip(anchor: Element, text: () => string): void {
  anchor.setAttribute('title', '');
  // Pointer events, not mouse events: disabled buttons get these too.
  anchor.addEventListener('pointerenter', () => show(anchor, text));
  anchor.addEventListener('pointerleave', () => hide(anchor));
  anchor.addEventListener('pointerdown', () => hide(anchor));
  anchor.addEventListener('click', () => hide(anchor));
  anchor.addEventListener('focus', () => anchor.matches(':focus-visible') && show(anchor, text));
  anchor.addEventListener('blur', () => hide(anchor));
  // Attached with the pointer already on it (the element showed up under it).
  try {
    if (anchor.matches(':hover')) show(anchor, text);
  } catch {
    // no :hover in this DOM
  }
}
