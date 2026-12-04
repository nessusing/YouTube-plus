// The layer over the player (F-12-AC12): the caption-style cards, drawn
// from the video's time every frame, so pausing, seeking back and playback
// speed need nothing special. Hidden in the miniplayer, popped out
// (F-11), during ads and off the watch page. At the top of the player (F-12-AC12):
// below the title bar while it shows, below the captions when they sit in the
// upper half. Styles (F-12): the card, comments flying across (same comments,
// same times), or a comments panel on the right (its own feed).

import type { DanmakuStyle } from '@/core/settings';
import { CardView } from './card-view';
import type { CommentFeed } from './feed';
import { flyItems, type FlyItem } from './fly';
import { FlyView } from './fly-view';
import { nextStartIn, slotsAt } from './frame';
import { CommentPanel } from './panel';
import type { DisplayParams } from './params';
import { type Slot, slotEnd } from './schedule';

/** Space between the card and what it stays below. */
const GAP_PX = 8;
/**
 * F-01-AC10, D-047: at most this long between looks, to notice the controls,
 * a resize, another page or strips about to fly in (events wake it sooner).
 * Frame by frame only while a card fades; flying strips move by themselves.
 */
export const IDLE_MS = 250;
/** What wakes the layer at once: playing, pausing, seeking, buffering, another page. */
const WAKE_EVENTS = ['play', 'playing', 'pause', 'waiting', 'seeking', 'seeked', 'ratechange', 'yt-navigate-finish', 'fullscreenchange'];

export interface Overlay {
  enable(): void;
  disable(): void;
  /** The cards and whose video they are for; [] hides. */
  setSlots(videoId: string, slots: Slot[]): void;
  setDisplay(p: DisplayParams, debug: boolean, style: DanmakuStyle): void;
  /** The panel's comments (style 'panel'); undefined hides it. */
  setFeed(feed: CommentFeed | undefined): void;
  /** The feed loaded more. */
  feedChanged(): void;
}

/** The top-of-player chrome that shows with the controls: the title (fullscreen), its gradient. */
const TOP_CHROME = '.ytp-chrome-top, .ytp-fullscreen-metadata';

/** Where the card's top goes, in px from the player's top. */
function topOf(player: HTMLElement, pr: DOMRect): number {
  let top = Math.max(12, pr.height * 0.04);
  const below = (r: DOMRect) => { top = Math.max(top, r.bottom - pr.top + GAP_PX); };
  if (!player.classList.contains('ytp-autohide')) {
    for (const el of player.querySelectorAll<HTMLElement>(TOP_CHROME)) {
      const r = el.getBoundingClientRect();
      // Only what really shows, and only the top part (a tall overlay is not a title bar).
      if (!r.height || r.top - pr.top > pr.height / 4 || getComputedStyle(el).opacity === '0') continue;
      below(r);
    }
  }
  // Captions in the upper half; the user can drag them anywhere.
  for (const w of player.querySelectorAll('.ytp-caption-window-container .caption-window')) {
    const r = w.getBoundingClientRect();
    if (!r.height || r.top >= pr.top + pr.height / 2) continue;
    below(r);
  }
  return top;
}

/** Where cards may show: the watch page's player, not minimized, popped out or in an ad. */
export function playerToShow(): HTMLElement | null {
  if (location.pathname !== '/watch') return null;
  if (document.documentElement.hasAttribute('data-ytpp-pip')) return null;
  if (document.querySelector('ytd-app')?.hasAttribute('miniplayer-is-active')) return null;
  const p = document.querySelector<HTMLElement>('#movie_player');
  if (!p || p.classList.contains('ytp-player-minimized') || p.classList.contains('ad-showing')) return null;
  return p;
}

export function overlay(): Overlay {
  const view = new CardView();
  view.host.classList.add('ytpp-dm-layer');
  view.host.style.transition = 'top 200ms ease';
  const fly = new FlyView();
  fly.host.classList.add('ytpp-dm-fly');
  const panel = new CommentPanel((sec) => {
    const v = document.querySelector<HTMLVideoElement>('#movie_player video');
    if (v) v.currentTime = sec;
  });
  let display: DisplayParams | undefined;
  let debug = false;
  let style: DanmakuStyle = 'card';
  let videoId = '';
  let slots: Slot[] = [];
  let feed: CommentFeed | undefined;
  /** flyItems of the current slots and display params. */
  let flying: { slots: Slot[]; p: DisplayParams; items: FlyItem[] } | undefined;
  const flyingNow = (p: DisplayParams) => {
    if (flying?.slots !== slots || flying.p !== p) flying = { slots, p, items: flyItems(slots, p) };
    return flying.items;
  };
  let raf = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let on = false;
  let lastT = -1;
  let search = '';
  let here: string | null = null;
  /** The watch page's video id, parsed once per URL. */
  const videoHere = () => {
    if (location.search !== search) {
      search = location.search;
      here = new URLSearchParams(search).get('v');
    }
    return here;
  };
  /** After a seek into cards with too little of them left: not shown (F-12-AC12). */
  const skipped = new Set<Slot>();

  const hideCard = () => { if (display) view.draw([], { p: display, width: 0, height: 0, top: 0 }); };

  const run = () => {
    raf = 0;
    idle = undefined;
    if (!on) return;
    const ms = draw();
    if (ms <= 0) raf = requestAnimationFrame(run);
    else idle = setTimeout(run, ms);
  };
  /** Draw now (next frame) instead of at the next idle check. */
  const wake = () => {
    if (!on || raf) return;
    clearTimeout(idle);
    idle = undefined;
    raf = requestAnimationFrame(run);
  };
  const onWake = (e: Event) => {
    // Media events do not bubble: caught on the way down; only the player's video counts.
    if (e.target instanceof HTMLMediaElement && !e.target.closest('#movie_player')) return;
    wake();
  };

  /** Draw now; returns ms until it should draw again (0: next frame). */
  const draw = (): number => {
    const player = playerToShow();
    const video = player?.querySelector('video');
    // The cards belong to one video; on the watch page the URL says which is on.
    const here = videoHere();
    if (style === 'panel') {
      hideCard();
      fly.clear();
      if (!player || !feed || here !== feed.videoId) {
        panel.host.remove();
        return IDLE_MS;
      }
      if (panel.host.parentElement !== player) {
        player.append(panel.host);
        panel.update();
      }
      const pr = player.getBoundingClientRect();
      panel.layout(pr.width);
      return IDLE_MS;
    }
    panel.host.remove();
    if (!player || !video || !display || !slots.length || here !== videoId) {
      hideCard();
      fly.clear();
      return IDLE_MS;
    }
    const t = video.currentTime;
    // Buffering counts as stopped: the time stands still while it waits.
    const moving = !video.paused && !video.ended && video.readyState > 2;
    const rate = video.playbackRate || 1;
    if (style === 'fly') {
      hideCard();
      if (fly.host.parentElement !== player) player.append(fly.host);
      const pr = player.getBoundingClientRect();
      fly.draw(flyingNow(display), t, { p: display, width: pr.width, height: pr.height, top: topOf(player, pr), debug, running: moving, rate });
      return IDLE_MS;
    }
    fly.clear();
    if (view.host.parentElement !== player) player.append(view.host);
    const atT = slotsAt(slots, t);
    if (Math.abs(t - lastT) > 1) {
      skipped.clear();
      for (const slot of atT) if (slotEnd(slot) - t < display.resumeMinSec) skipped.add(slot);
    }
    lastT = t;
    const pr = player.getBoundingClientRect();
    const shown = atT.filter((slot) => !skipped.has(slot)).map((slot) => ({ slot, t: t - slot.start }));
    const next = Math.min(view.draw(shown, { p: display, width: pr.width, height: pr.height, top: topOf(player, pr), debug }), nextStartIn(slots, t));
    if (!moving) return IDLE_MS;
    // Video seconds to real ms; a frame early rather than late.
    const ms = (next * 1000) / rate - 16;
    return ms <= 0 ? 0 : Math.min(IDLE_MS, ms);
  };

  return {
    enable() {
      if (on) return;
      on = true;
      for (const type of WAKE_EVENTS) document.addEventListener(type, onWake, true);
      wake();
    },
    disable() {
      on = false;
      for (const type of WAKE_EVENTS) document.removeEventListener(type, onWake, true);
      cancelAnimationFrame(raf);
      clearTimeout(idle);
      raf = 0;
      idle = undefined;
      view.host.remove();
      fly.clear();
      fly.host.remove();
      panel.host.remove();
      panel.setFeed(undefined);
      slots = [];
      feed = undefined;
    },
    setSlots(id, s) {
      videoId = id;
      slots = s;
      wake();
    },
    setDisplay(p, d, s) {
      display = p;
      debug = d;
      style = s;
      wake();
    },
    setFeed(f) {
      feed = f;
      panel.setFeed(f);
      wake();
    },
    feedChanged() {
      panel.update();
    },
  };
}
