// F-26, page side (MAIN world): YouTube's hover-preview player (sound,
// picking up where it was, AC10–AC13) and the side guide as a drawer (AC8).
// Acts only while the isolated side sets html[data-ytpp-home] and the home
// page is shown, so every other page keeps YouTube's own behaviour (AC2); only
// a preview heard but not seen is stopped on any page (D-054).

import { whenElement } from '@/core/dom';
import { HOME_ATTR, HOME_GUIDE_ATTR, HOME_SHOWN, HOME_SOUND_ATTR, PER_ROW_VAR, SHELF_COUNT_VAR } from './home-core';
import { PointerHold, PreviewKeeper, type PreviewPlayer } from './preview-core';

const TICK_MS = 250;
/** sessionStorage: the user muted a preview in this tab (AC13). */
const MUTED_KEY = 'ytpp-home-preview-muted';
const PREVIEW = '#video-preview ytd-video-preview';
const PLAYER = '#video-preview #inline-preview-player';
const MUTE_BUTTON = `${PREVIEW} yt-mute-toggle-button, ${PREVIEW} .ytmMuteButtonButton`;
const GUIDE_BUTTON = '#guide-button';
const MINI_ACTIVE_ATTR = 'miniplayer-is-active';

interface PlayerApi extends HTMLElement {
  getPlayerState?: () => number;
  getCurrentTime?: () => number;
  seekTo?: (s: number, allowSeekAhead: boolean) => void;
  isMuted?: () => boolean;
  mute?: () => void;
  unMute?: () => void;
  playVideo?: () => void;
  pauseVideo?: () => void;
  getVideoData?: () => { video_id?: string } | undefined;
}

/** tp-yt-app-drawer (Polymer app-drawer). */
interface Drawer extends HTMLElement {
  persistent: boolean;
  opened: boolean;
}

const html = document.documentElement;
const homeShown = () => html.hasAttribute(HOME_ATTR) && !!document.querySelector(HOME_SHOWN);

function session(): { get(): boolean; set(v: boolean): void } {
  return {
    get: () => {
      try { return sessionStorage.getItem(MUTED_KEY) === '1'; } catch { return false; }
    },
    set: (v) => {
      try { if (v) sessionStorage.setItem(MUTED_KEY, '1'); else sessionStorage.removeItem(MUTED_KEY); } catch { /* private mode */ }
    },
  };
}

function adapt(p: PlayerApi): PreviewPlayer {
  return {
    videoId: () => p.getVideoData?.()?.video_id || undefined,
    shown: () => {
      const box = document.querySelector<HTMLElement>(PREVIEW);
      return !!box && box.classList.contains('ytdVideoPreviewActive') && box.getBoundingClientRect().width > 0;
    },
    // 1 playing, 3 buffering.
    playing: () => p.getPlayerState?.() === 1,
    buffering: () => p.getPlayerState?.() === 3,
    time: () => p.getCurrentTime?.() ?? 0,
    muted: () => p.isMuted?.() ?? true,
    seek: (s) => p.seekTo?.(s, true),
    mute: () => p.mute?.(),
    unMute: () => p.unMute?.(),
    play: () => p.playVideo?.(),
    pause: () => p.pauseVideo?.(),
  };
}

function holdWhenMiniplayerCloses(hold: PointerHold): void {
  window.addEventListener('mousemove', (e) => hold.move(e.clientX, e.clientY), { capture: true, passive: true });
  whenElement('ytd-app', (app) => {
    let mini = app.hasAttribute(MINI_ACTIVE_ATTR);
    new MutationObserver(() => {
      const was = mini;
      mini = app.hasAttribute(MINI_ACTIVE_ATTR);
      if (was && !mini) hold.hold();
    }).observe(app, { attributes: true, attributeFilter: [MINI_ACTIVE_ATTR] });
  });
}

function startPreview(): void {
  const hold = new PointerHold();
  holdWhenMiniplayerCloses(hold);
  const muted = session();
  const keeper = new PreviewKeeper({
    userMuted: muted.get,
    setUserMuted: muted.set,
    canSound: () => !hold.held && (navigator.userActivation?.hasBeenActive ?? true),
    wantSound: () => html.hasAttribute(HOME_SOUND_ATTR),
  });
  setInterval(() => {
    if (document.hidden || !html.hasAttribute(HOME_ATTR)) return;
    const p = document.querySelector<PlayerApi>(PLAYER);
    const preview = p ? adapt(p) : undefined;
    const now = performance.now();
    keeper.stopUnseen(preview, now);
    if (homeShown()) keeper.tick(preview, now);
  }, TICK_MS);
  document.addEventListener('click', (e) => {
    if (homeShown() && (e.target as Element | null)?.closest?.(MUTE_BUTTON)) keeper.userToggledMute();
  }, true);
  for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => keeper.gesture(), true);
}

/**
 * AC8: on the home page the guide is hidden; ☰ pulls it out over the page as
 * a drawer (the way the watch page does) instead of switching YouTube's
 * full / mini guide, which YouTube remembers for every page.
 */
function startGuide(): void {
  let saved: { persistent: boolean; opened: boolean } | undefined;
  const drawer = () => document.querySelector<Drawer>('tp-yt-app-drawer#guide');
  const ours = () => homeShown() && html.hasAttribute(HOME_GUIDE_ATTR);

  const restore = () => {
    const d = drawer();
    if (!saved || !d) return;
    d.persistent = saved.persistent;
    d.opened = saved.opened;
    saved = undefined;
  };

  document.addEventListener('click', (e) => {
    if (!ours() || !(e.target as Element | null)?.closest?.(GUIDE_BUTTON)) return;
    const d = drawer();
    if (!d) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    saved ??= { persistent: d.persistent, opened: d.opened };
    if (d.persistent) {
      d.persistent = false;
      d.opened = true;
    } else d.opened = !d.opened;
  }, true);
  // Leaving the home page, or the setting turned off: give YouTube its guide back.
  document.addEventListener('yt-navigate-start', restore);
  new MutationObserver(() => {
    if (!html.hasAttribute(HOME_GUIDE_ATTR)) restore();
  }).observe(html, { attributes: true, attributeFilter: [HOME_ATTR, HOME_GUIDE_ATTR] });
}

/** ytd-rich-shelf-renderer (Polymer): it draws only `elementsPerRow` of its cards. */
interface Shelf extends HTMLElement {
  elementsPerRow?: number;
  data?: { contents?: unknown[] };
  refreshGridLayoutNew?: () => void;
}

/**
 * F-26-AC14: the Shorts shelf counts its own cards, so CSS alone leaves its row
 * short. It recounts when the window changes, hence the polling.
 */
function startShelves(): void {
  const changed = new Set<Shelf>();
  setInterval(() => {
    if (document.hidden) return;
    if (!html.hasAttribute(HOME_ATTR)) {
      for (const shelf of changed) {
        shelf.style.removeProperty(SHELF_COUNT_VAR);
        shelf.refreshGridLayoutNew?.();
      }
      changed.clear();
      return;
    }
    const perRow = Number(html.style.getPropertyValue(PER_ROW_VAR));
    if (!perRow || !homeShown()) return;
    for (const shelf of document.querySelectorAll<Shelf>(`${HOME_SHOWN} ytd-rich-shelf-renderer[is-shorts]`)) {
      const count = Math.min(perRow * 2, shelf.data?.contents?.length ?? 0);
      if (!count || !shelf.elementsPerRow) continue;
      if (shelf.elementsPerRow !== count) shelf.elementsPerRow = count;
      if (shelf.style.getPropertyValue(SHELF_COUNT_VAR) !== String(count)) shelf.style.setProperty(SHELF_COUNT_VAR, String(count));
      changed.add(shelf);
    }
  }, TICK_MS);
}

export function startHomeMain(): void {
  startShelves();
  startPreview();
  startGuide();
}
