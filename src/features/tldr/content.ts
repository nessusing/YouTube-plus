// TL;DR in YouTube tabs (F-03 content script): scan thumbnails, add
// icons, track visibility and foreground, talk to the service worker.

import { initLang } from '@/core/i18n';
import { createLogger } from '@/core/log';
import { featureOn, getSettings, onSettingsChanged } from '@/core/settings';
import { Icon } from './icon';
import { PORT_NAME, type ToService, type ToTab } from './messages';
import { inspect, itemUnder, scan, touchedItems, type Found } from './scanner';
import { Tooltip } from './tooltip';
import type { BadgeState } from './types';

export async function startTldr(): Promise<void> {
  const log = createLogger('tldr');
  let enabled = featureOn(await getSettings(), 'tldr');
  let port: Browser.runtime.Port | undefined;
  const icons = new Map<Element, Icon>(); // item element → icon (items get recycled)
  const states = new Map<string, BadgeState>();
  const titles = new Map<string, string>();
  const visible = new Set<string>();
  let mo: MutationObserver | undefined;
  let io: IntersectionObserver | undefined;
  let scanTimer: ReturnType<typeof setTimeout> | undefined;
  /** Items the DOM changes since the last scan touched; 'all': scan the page. */
  let touched: Set<Element> | 'all' = 'all';
  let gone = false;
  /** Icons whose badge was not laid out when they went in: measured again later. */
  const unaligned = new Set<Icon>();
  let ping: ReturnType<typeof setInterval> | undefined;

  const send = (m: ToService) => {
    try {
      if (!port) connect();
      port?.postMessage(m);
    } catch {
      port = undefined;
    }
  };

  const tooltip = new Tooltip({
    regenerate: (videoId) => send({ type: 'regenerate', item: { videoId, title: titles.get(videoId) ?? '' } }),
    signin: () => send({ type: 'signin' }),
    recheck: () => send({ type: 'recheck' }),
  });

  // YouTube's hover preview player is a separate layer above the thumbnail
  // (F-03-AC2 wants the icon above it): float a copy over the hovered item.
  let floater: { icon: Icon; for: Icon } | undefined;
  const hideFloater = () => {
    floater?.icon.host.remove();
    floater = undefined;
  };
  const showFloater = (real: Icon) => {
    if (floater?.for === real) return;
    hideFloater();
    const r = real.host.getBoundingClientRect();
    if (!r.width) return;
    const icon = new Icon(real.videoId, () => onIconClick(real));
    icon.set(real.state);
    // Above the preview (z-index auto) but below the masthead (2020) and the miniplayer (2030).
    icon.host.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;right:auto;bottom:auto;z-index:2010;`;
    document.documentElement.append(icon.host);
    floater = { icon, for: real };
  };
  // The preview layer is not inside the item: what is under the pointer there (F-01-AC11).
  let pending: PointerEvent | undefined;
  const onPointerOver = (e: PointerEvent) => {
    if (!pending) requestAnimationFrame(() => {
      const ev = pending!;
      pending = undefined;
      const path = ev.composedPath();
      if (floater && path.includes(floater.icon.host)) return;
      // A thumbnail under the miniplayer or the masthead is not being hovered.
      if (path.some((n) => n instanceof Element && (n.tagName === 'YTD-MINIPLAYER' || n.id === 'masthead-container'))) return hideFloater();
      const target = path.find((n): n is Element => n instanceof Element && !n.tagName.startsWith('YTPP-')) ?? null;
      const item = icons.size ? itemUnder(target, ev.clientX, ev.clientY, (el) => icons.has(el)) : undefined;
      const icon = item && icons.get(item);
      if (icon) showFloater(icon);
      else hideFloater();
    });
    pending = e;
  };

  const onState = (m: ToTab) => {
    states.set(m.videoId, m.badge);
    for (const icon of icons.values()) if (icon.videoId === m.videoId) icon.set(m.badge);
    if (floater?.for.videoId === m.videoId) floater.icon.set(m.badge);
    tooltip.update(m.videoId, m.badge);
  };

  function connect() {
    port = browser.runtime.connect({ name: PORT_NAME });
    port.onMessage.addListener((m: ToTab) => m.type === 'state' && onState(m));
    port.onDisconnect.addListener(() => {
      port = undefined;
      // Service worker restarted: re-announce what we have.
      if (enabled) setTimeout(() => announce(scan(document), true), 1000);
    });
    port.postMessage({ type: 'foreground', visible: document.visibilityState === 'visible' } satisfies ToService);
  }

  const onIconClick = (icon: Icon) => {
    const title = titles.get(icon.videoId) ?? '';
    const anchor = icon.host.parentElement ?? icon.host;
    if (icon.state.state === 'error' || icon.state.state === 'idle' || icon.state.state === 'queued') {
      send({ type: 'click', item: { videoId: icon.videoId, title } });
    }
    tooltip.open(anchor, icon.videoId, states.get(icon.videoId) ?? icon.state);
  };

  /** Measure all, then write all: one layout for the lot (F-01-AC11). */
  const align = (list: Iterable<Icon>) => {
    const todo = [...list].filter((i) => i.host.isConnected);
    const sizes = todo.map((i) => i.measure());
    todo.forEach((icon, k) => {
      icon.apply(sizes[k]);
      if (icon.aligned) unaligned.delete(icon);
      else unaligned.add(icon);
    });
  };

  /** Make sure each found item has an icon for its current video; report new ones (force: all of them). */
  const announce = (found: Found[], force = false) => {
    const fresh: Found[] = [];
    const moved: Icon[] = [];
    for (const f of found) {
      titles.set(f.videoId, f.title);
      let icon = icons.get(f.el);
      if (!icon || icon.videoId !== f.videoId) {
        if (icon) {
          icon.host.remove();
          unaligned.delete(icon);
        }
        icon = new Icon(f.videoId, onIconClick);
        icons.set(f.el, icon);
        const known = states.get(f.videoId);
        if (known) icon.set(known);
        else fresh.push(f);
        io?.observe(f.el);
      } else if (force) fresh.push(f);
      if (icon.attach(f.thumb) || !icon.aligned) moved.push(icon);
    }
    align(new Set([...moved, ...unaligned]));
    if (fresh.length) send({ type: 'want', items: fresh.map((f) => ({ videoId: f.videoId, title: f.title, visible: visible.has(f.videoId) })) });
  };

  const dropGone = () => {
    for (const [el, icon] of icons) if (!el.isConnected) {
      icon.host.remove();
      icons.delete(el);
      unaligned.delete(icon);
    }
  };

  const runScan = () => {
    scanTimer = undefined;
    const what = touched;
    touched = new Set();
    if (gone || what === 'all') dropGone();
    gone = false;
    if (what === 'all') return announce(scan(document), true);
    // Only the touched items; one that stopped qualifying (now a Short, live) loses its icon.
    const found: Found[] = [];
    for (const el of what) {
      const f = el.isConnected ? inspect(el) : undefined;
      if (f) found.push(f);
      else if (icons.has(el)) {
        const icon = icons.get(el)!;
        icon.host.remove();
        icons.delete(el);
        unaligned.delete(icon);
      }
    }
    announce(found);
  };
  const queueScan = () => {
    scanTimer ??= setTimeout(runScan, 300);
  };
  const rescan = () => {
    touched = 'all';
    queueScan();
  };
  const onMutations = (records: MutationRecord[]) => {
    const t = touchedItems(records);
    if (t.removed) gone = true;
    if (touched !== 'all') for (const el of t.items) touched.add(el);
    if (t.items.length || t.removed) queueScan();
  };

  const onIntersect = (entries: IntersectionObserverEntry[]) => {
    const shown: string[] = [];
    const hidden: string[] = [];
    for (const e of entries) {
      const id = icons.get(e.target)?.videoId;
      if (!id) continue;
      if (e.isIntersecting) {
        const icon = icons.get(e.target)!;
        if (!icon.aligned) align([icon]);
        visible.add(id);
        shown.push(id);
      } else {
        visible.delete(id);
        hidden.push(id);
      }
    }
    if (shown.length || hidden.length) send({ type: 'visible', shown, hidden });
  };

  // The badges move with the thumbnails' size: measure every icon again once resizing settles.
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => align(icons.values()), 300);
  };

  const onVisibility = () => send({ type: 'foreground', visible: document.visibilityState === 'visible' });

  const on = () => {
    io = new IntersectionObserver(onIntersect, { rootMargin: '200px 0px' });
    mo = new MutationObserver(onMutations);
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('pointermove', onPointerOver, { capture: true, passive: true });
    window.addEventListener('scroll', hideFloater, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    // Keep the service worker awake while this tab is in front (MV3 idles it after ~30 s).
    ping = setInterval(() => document.visibilityState === 'visible' && send({ type: 'ping' }), 20_000);
    rescan();
  };

  const off = () => {
    mo?.disconnect();
    io?.disconnect();
    mo = io = undefined;
    if (ping) clearInterval(ping);
    clearTimeout(scanTimer);
    scanTimer = undefined;
    unaligned.clear();
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('pointermove', onPointerOver, true);
    window.removeEventListener('scroll', hideFloater);
    window.removeEventListener('resize', onResize);
    clearTimeout(resizeTimer);
    hideFloater();
    for (const icon of icons.values()) icon.host.remove();
    icons.clear();
    // The service forgets this tab's videos with the port: ask for them all again next time.
    states.clear();
    visible.clear();
    tooltip.close();
    port?.disconnect();
    port = undefined;
  };

  // New UI language: rebuild the icons and tooltip text (summaries themselves are in the video's language).
  await initLang(() => {
    if (!enabled) return;
    states.clear();
    tooltip.close();
    announce(scan(document), true);
  });
  onSettingsChanged((s) => {
    if (featureOn(s, 'tldr') === enabled) return;
    enabled = featureOn(s, 'tldr');
    if (enabled) on();
    else off();
  });
  if (enabled) on();
  log.debug(`started on ${location.pathname}`);
}
