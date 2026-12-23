// Small DOM helpers shared by content scripts.

/** Adds/removes a <style> element by id; returns a function that removes it. */
export function injectStyle(id: string, css: string): () => void {
  let el = document.getElementById(id) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = id;
    (document.head ?? document.documentElement).append(el);
  }
  el.textContent = css;
  return () => el?.remove();
}

/** Runs cb once the selector matches, now or later. Returns a cancel function. */
export function whenElement<T extends Element>(selector: string, cb: (el: T) => void): () => void {
  const now = document.querySelector<T>(selector);
  if (now) {
    cb(now);
    return () => {};
  }
  const mo = new MutationObserver(() => {
    const el = document.querySelector<T>(selector);
    if (el) {
      mo.disconnect();
      cb(el);
    }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  return () => mo.disconnect();
}

/** A feature part that can be turned on and off at runtime. */
export interface Toggleable {
  enable(): void;
  disable(): void;
}

/**
 * Player parts whose DOM changes many times a second (clock, progress,
 * captions, tooltips) and never hold an element our buttons are placed by.
 */
const BUSY_PLAYER_PARTS = [
  '.ytp-time-display', '.ytp-progress-bar-container', '.ytp-chapter-container', '.ytp-caption-window-container',
  '.ytp-tooltip', '.ytp-storyboard-framepreview', '.ytp-bezel', '.ytp-spinner', '.ytp-ad-module',
].join(', ');

/** Our own custom elements (tooltips, layers). Our buttons do count: one is placed by another (F-21 after F-12). */
const ours = (n: Element) => n.tagName.startsWith('YTPP-');

/**
 * F-01-AC10: whether player DOM changes may have moved or dropped one of our
 * buttons: elements added or removed outside the busy parts. Text ticking,
 * captions and our own additions do not count, so playback wakes nothing.
 */
export function playerChromeChanged(records: MutationRecord[]): boolean {
  for (const r of records) {
    const target = r.target instanceof Element ? r.target : r.target.parentElement;
    if (!target || target.closest(BUSY_PLAYER_PARTS)) continue;
    for (const n of r.removedNodes) if (n instanceof Element) return true;
    for (const n of r.addedNodes) if (n instanceof Element && !ours(n)) return true;
  }
  return false;
}

const seenHere = new Set<string>();
/** True the first time in this tab, reloads included; when the tab's storage is closed to us, once per page. */
export function firstInTab(what: string): boolean {
  if (seenHere.has(what)) return false;
  try {
    const key = `ytpp-once-${what}`;
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, '1');
  } catch {
    seenHere.add(what);
  }
  return true;
}
