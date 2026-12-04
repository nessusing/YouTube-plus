// The thumbnail icon (F-03-AC2): inserted into the thumbnail's DOM,
// absolutely positioned above the duration badge, always shown.

import { t, type MsgKey } from '@/core/i18n';
import type { BadgeState } from './types';
import { PAGE_FONT } from '@/core/fonts';
import { tooltip } from '@/core/tooltip';

// A small "summary" glyph: a speech-bubble with three lines.
const GLYPH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-4 3.5V17H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="currentColor" opacity=".22"/><path d="M6.5 8h11M6.5 11h11M6.5 14h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';

/** The button's size, and the space between it and the duration badge under it. */
const ICON_SIZE = 28;
const BADGE_GAP = 2;

const CSS = `
  :host { all: initial; position: absolute; right: 4px; bottom: 30px; z-index: 1000; }
  button { all: unset; box-sizing: border-box; width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center;
    cursor: pointer; background: rgba(0,0,0,.72); color: #e8eaed; position: relative; transition: background .15s, color .15s, opacity .15s; }
  button:hover { background: rgba(0,0,0,.9); }
  button:focus-visible { outline: 2px solid #8ab4f8; outline-offset: 1px; }
  svg { width: 18px; height: 18px; }
  .idle { opacity: .55; }
  .idle:hover { opacity: 1; }
  .ready { background: #1a73e8; color: #fff; }
  .ready:hover { background: #1765cc; }
  /* Title verdict at a glance: green / amber / red (plain blue = no verdict). */
  .ready.match { background: #1e8e3e; }
  .ready.match:hover { background: #188038; }
  .ready.partial { background: #f9ab00; color: #202124; }
  .ready.partial:hover { background: #f29900; }
  .ready.mismatch { background: #d93025; }
  .ready.mismatch:hover { background: #c5221f; }
  .unreadable { color: #9aa0a6; opacity: .6; cursor: not-allowed; }
  .error { color: #f28b82; }
  .paused { color: #fdd663; cursor: default; }
  .signin { color: #fdd663; }
  .bang { position: absolute; right: 1px; bottom: 0; font: 700 11px/1 ${PAGE_FONT}; color: #fdd663; }
  .dot { position: absolute; right: 2px; bottom: 2px; width: 7px; height: 7px; border-radius: 50%; background: #fdd663; }
  .spin { position: absolute; inset: 3px; border: 2px solid rgba(255,255,255,.25); border-top-color: #8ab4f8; border-radius: 50%; animation: r .9s linear infinite; }
  .pause { position: absolute; right: 1px; bottom: 1px; font: 700 9px/1 ${PAGE_FONT}; }
  @keyframes r { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spin { animation-duration: 3s; } }
`;

const LABEL: Record<BadgeState['state'], MsgKey> = {
  idle: 'icon.idle',
  queued: 'icon.queued',
  running: 'icon.running',
  ready: 'icon.ready',
  unreadable: 'icon.unreadable',
  error: 'icon.error',
  paused: 'icon.paused',
  signin: 'icon.signin',
};

export class Icon {
  readonly host: HTMLElement;
  private btn: HTMLButtonElement;
  state: BadgeState = { state: 'idle' };

  constructor(public videoId: string, onClick: (icon: Icon) => void) {
    this.host = document.createElement('ytpp-tldr-icon');
    const root = this.host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><button type="button">${GLYPH}</button>`;
    this.btn = root.querySelector('button')!;
    // The icon sits inside the thumbnail link: keep clicks from navigating.
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    for (const t of ['mousedown', 'pointerdown', 'touchstart']) this.host.addEventListener(t, (e) => e.stopPropagation());
    tooltip(this.btn, () => this.btn.getAttribute('aria-label') ?? '');
    this.host.addEventListener('click', (e) => {
      stop(e);
      if (this.state.state === 'unreadable' || this.state.state === 'paused') return;
      onClick(this);
    });
    this.set({ state: 'idle' });
  }

  set(s: BadgeState): void {
    this.state = s;
    const verdict = s.state === 'ready' ? s.summary.titleMatch?.verdict : undefined;
    this.btn.className = verdict ? `${s.state} ${verdict}` : s.state;
    this.btn.querySelector('.dot, .spin, .pause, .bang')?.remove();
    const extra = s.state === 'queued' ? 'dot' : s.state === 'running' ? 'spin' : s.state === 'paused' ? 'pause' : s.state === 'signin' ? 'bang' : '';
    if (extra) {
      const d = document.createElement('span');
      d.className = extra;
      if (extra === 'pause') d.textContent = 'Ⅱ';
      if (extra === 'bang') d.textContent = '!';
      this.btn.append(d);
    }
    let label = t(LABEL[s.state]);
    if (verdict) label += `${t('sep')}${t(`verdict.${verdict}`)}`;
    if (s.state === 'unreadable' || s.state === 'error') label += `${t('sep')}${s.reason}`;
    if (s.state === 'paused') label += `${t('sep')}${s.reason}${s.until ? t('icon.resumeIn', { n: Math.ceil((s.until - Date.now()) / 60000) }) : ''}`;
    this.btn.setAttribute('aria-label', label);
    this.btn.setAttribute('aria-disabled', String(s.state === 'unreadable' || s.state === 'paused'));
  }

  /** Placed against its duration badge (false: not laid out yet, measure again later). */
  aligned = false;

  /** Into the thumbnail; true if it moved there (it needs measuring again). */
  attach(thumb: HTMLElement): boolean {
    if (this.host.parentElement === thumb) return false;
    thumb.append(this.host);
    this.aligned = false;
    return true;
  }

  /**
   * Sit just above the duration badge, right edges lined up. The badge is
   * placed differently in the grid and in the playlist panel (F-03-AC2), so
   * measure. Read-only: apply() writes, so many icons lay out once (F-01-AC11).
   */
  measure(): { right?: number; bottom?: number } | undefined {
    const thumb = this.host.parentElement;
    const badge = thumb?.querySelector<HTMLElement>('badge-shape, ytd-thumbnail-overlay-time-status-renderer #time-status');
    const box = this.host.offsetParent;
    if (!badge || !box) return undefined;
    const b = badge.getBoundingClientRect();
    if (!b.width) return undefined; // not laid out yet
    const r = box.getBoundingClientRect();
    const right = Math.round(r.right - b.right);
    const bottom = Math.round(r.bottom - b.top) + BADGE_GAP;
    return {
      right: right >= 0 && right < 40 ? right : undefined,
      bottom: bottom >= 0 && bottom + ICON_SIZE <= r.height ? bottom : undefined,
    };
  }

  apply(m: { right?: number; bottom?: number } | undefined): void {
    if (!m) return;
    this.aligned = true;
    if (m.right !== undefined) this.host.style.right = `${m.right}px`;
    if (m.bottom !== undefined) this.host.style.bottom = `${m.bottom}px`;
  }
}
