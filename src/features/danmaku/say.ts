// The danmaku input (F-21): in the control bar right after the danmaku
// button, there only while danmaku is on. The moment it will be posted at
// sits at its left (click: now; ×: post without one), the characters left at
// its right.
// Keys typed into it stay there (the player would take k, f, m, space,
// digits…); Enter sends. While it has focus or text, the control bar stays.
// Enter elsewhere on the page, on nothing that takes it, puts the focus in it.

import { injectStyle, playerChromeChanged, whenElement } from '@/core/dom';
import { t } from '@/core/i18n';
import { clock } from './preview';
import { charCount, clip, fits, SAY_MAX, SayStamp } from './say-state';
import { PLAYER_FONT } from '@/core/fonts';
import { playerTooltip, showAbove, type PlayerTooltip } from '@/features/player/tooltip';

const CSS = `
#movie_player .ytpp-dm-say { display: flex; align-items: center; gap: 6px; box-sizing: border-box; width: 240px; height: 32px; margin: auto 4px;
  padding: 0 4px 0 6px; border-radius: 16px; background: rgba(255,255,255,.12); color: #fff; font: 500 14px/1 ${PLAYER_FONT}; align-self: center; }
#movie_player .ytpp-dm-say:focus-within { background: rgba(255,255,255,.2); }
#movie_player .ytpp-dm-say[hidden], html[data-ytpp-float] #movie_player .ytpp-dm-say, ytd-app[miniplayer-is-active] #movie_player .ytpp-dm-say { display: none; }
#movie_player .ytpp-dm-say input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; padding: 0; background: transparent; color: inherit; font: inherit; }
#movie_player .ytpp-dm-say input::placeholder { color: #fff; opacity: 1; }
/* No moment shown: room of about two spaces before the text. */
#movie_player .ytpp-dm-say .pill[hidden] + input { padding-left: 0.6em; }
#movie_player .ytpp-dm-say .pill { flex: none; display: flex; overflow: hidden; border-radius: 10px; background: rgba(255,255,255,.16); }
#movie_player .ytpp-dm-say .pill[hidden] { display: none; }
#movie_player .ytpp-dm-say .pill button { border: 0; padding: 3px 6px; background: transparent; color: inherit; font: inherit; font-variant-numeric: tabular-nums; cursor: pointer; }
#movie_player .ytpp-dm-say .pill button:hover { background: rgba(255,255,255,.16); }
#movie_player .ytpp-dm-say .pill .stamp { padding-right: 3px; }
#movie_player .ytpp-dm-say .pill .unstamp { padding-left: 3px; }
#movie_player .ytpp-dm-say .left { flex: none; color: rgba(255,255,255,.6); font-size: 12px; font-variant-numeric: tabular-nums; }
#movie_player .ytpp-dm-say .send { flex: none; display: flex; align-items: center; justify-content: center; width: 26px; height: 26px; border: 0; padding: 0; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; }
#movie_player .ytpp-dm-say .send:hover:not(:disabled) { background: rgba(255,255,255,.2); }
#movie_player .ytpp-dm-say .send:disabled { opacity: .35; cursor: default; }
#movie_player .ytpp-dm-say .send svg { width: 18px; height: 18px; fill: currentColor; }
#movie_player .ytpp-dm-say .send .wait { font-size: 12px; font-variant-numeric: tabular-nums; }
#movie_player .ytpp-dm-say .send .wait:empty, #movie_player .ytpp-dm-say .send[data-wait] svg { display: none; }
#movie_player .ytpp-dm-say[data-blocked] { opacity: .5; }
#movie_player .ytpp-dm-say[data-blocked] .left { display: none; }
`;

const KEY_EVENTS = ['keydown', 'keypress', 'keyup'] as const;
const SEND_PATH = 'M3.4 20.4 20.85 12.92a1 1 0 0 0 0-1.84L3.4 3.6a.99.99 0 0 0-1.39.91L2 9.12c0 .5.37.93.87.99L17 12 2.87 13.88c-.5.07-.87.5-.87 1l.01 4.61c0 .71.73 1.2 1.39.91z';
/** How often the control bar is woken while we hold it (it hides after ~3 s idle). */
const WAKE_MS = 1000;

export interface SayDeps {
  /** The video's time now, in seconds. */
  now(): number;
  /** Post it (the body, and the moment unless it was removed); rejects with a message to show. */
  send(sec: number | undefined, body: string): Promise<void>;
  /** Keep the control bar from hiding. */
  wake(): void;
  /** F-21-AC4: ms until the next one may go (0: now). */
  waitMs(): number;
}

export interface DanmakuSay {
  enable(): void;
  disable(): void;
  /** Shown only while danmaku is on and a watch video is in the player. */
  setShown(on: boolean): void;
  /** Why it cannot send here (dimmed, said in place of the placeholder); undefined: it can. */
  setBlocked(reason: string | undefined): void;
  /** A new video: start over (the text typed for the last one is dropped). */
  reset(): void;
  /** Something it shows changed (the send limit, from another tab too). */
  refresh(): void;
}

/** What takes Enter itself. */
const INTERACTIVE = 'a[href], button, input, textarea, select, [contenteditable=""], [contenteditable="true"], [role]';

/** F-21-AC12: is the focus on nothing that takes Enter: the page, or the player but none of its controls? */
export function idle(target: EventTarget | undefined): boolean {
  if (!(target instanceof Element) || target === document.body || target === document.documentElement) return true;
  const player = target.closest('#movie_player');
  if (!player) return false;
  const hit = target.closest(INTERACTIVE);
  return !hit || !player.contains(hit) || hit === player;
}

export function danmakuSay(deps: SayDeps): DanmakuSay {
  let removeStyle: (() => void) | undefined;
  let cancelWait: (() => void) | undefined;
  let active = false;
  let shown = false;
  let blocked: string | undefined;
  let sending = false;
  let queued = false;
  let wakeTimer: ReturnType<typeof setInterval> | undefined;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  let waitEl!: HTMLSpanElement;
  let box: HTMLDivElement | undefined;
  let input!: HTMLInputElement;
  let stampBtn!: HTMLButtonElement;
  let pill!: HTMLSpanElement;
  let left!: HTMLSpanElement;
  let sendBtn!: HTMLButtonElement;
  const stamp = new SayStamp();
  let ro: ResizeObserver | undefined;
  let tip: PlayerTooltip | undefined;
  let hovered: Element | undefined;

  const render = () => {
    if (!box) return;
    box.toggleAttribute('data-blocked', !!blocked);
    input.disabled = !!blocked;
    input.placeholder = blocked ?? t('dm.say.placeholder');
    stampBtn.textContent = stamp.sec === undefined ? '' : clock(stamp.sec);
    pill.hidden = stamp.sec === undefined;
    const n = SAY_MAX - charCount(input.value);
    left.textContent = String(n);
    // F-21-AC4: over the limit, the send button dims and counts down; the text stays.
    const wait = blocked ? 0 : deps.waitMs();
    const secs = Math.ceil(wait / 1000);
    sendBtn.toggleAttribute('data-wait', wait > 0);
    waitEl.textContent = wait > 0 ? String(secs) : '';
    sendBtn.disabled = !!blocked || sending || wait > 0 || !input.value.trim();
    renderTip();
    clearTimeout(waitTimer);
    waitTimer = wait > 0 ? setTimeout(render, wait % 1000 || 1000) : undefined;
    holdBar();
  };

  /** What the part under the pointer says (F-01-AC9); blocked, the whole box says why. */
  const tipText = (part: Element): string => {
    if (blocked) return blocked;
    if (part.matches('.stamp')) return t('dm.say.stamp');
    if (part.matches('.unstamp')) return t('dm.say.unstamp');
    if (part.matches('.left')) return t('dm.say.left', { n: SAY_MAX - charCount(input.value) });
    if (!part.matches('.send')) return '';
    const wait = deps.waitMs();
    return wait > 0 ? t('dm.say.wait', { n: Math.ceil(wait / 1000) }) : t('dm.say.send');
  };

  const renderTip = () => {
    const player = box?.closest<HTMLElement>('#movie_player');
    const anchor = blocked ? box : hovered;
    // A part that went away (× pressed, the box hidden) takes its tooltip along.
    const text = hovered && player && anchor && !box!.hidden && !hovered.closest('[hidden]') ? tipText(hovered) : '';
    if (!text) {
      if (tip) tip.el.style.display = 'none';
      return;
    }
    tip ??= playerTooltip('ytpp-dm-say-tip');
    showAbove(tip, anchor!, player!, text);
  };

  const hover = (part: Element | undefined) => {
    hovered = part;
    renderTip();
  };

  /** F-21-AC6: while it has focus or text, the control bar does not hide. */
  const holdBar = () => {
    const hold = !!box && shown && !box.hidden && (document.activeElement === input || !!input.value.trim());
    if (hold && !wakeTimer) {
      deps.wake();
      wakeTimer = setInterval(() => deps.wake(), WAKE_MS);
    } else if (!hold && wakeTimer) {
      clearInterval(wakeTimer);
      wakeTimer = undefined;
    }
  };

  const send = async () => {
    const body = input.value.trim();
    if (!body || blocked || sending || deps.waitMs() > 0) return;
    const sec = stamp.dropped ? undefined : (stamp.sec ?? deps.now());
    sending = true;
    render();
    try {
      await deps.send(sec, body);
      // F-21-AC9: only a sent one is cleared; a failed one stays to try again.
      input.value = '';
      stamp.clear();
    } catch {
      // The caller says why.
    } finally {
      sending = false;
      render();
    }
  };

  /**
   * F-21-AC6: the player's shortcuts must not see what is typed here. YouTube
   * listens on document in the capture phase (measured 2026-11-28), so keys
   * aimed at the input are stopped on window, before that.
   */
  const onKey = (e: Event) => {
    if (!box) return;
    if (!box.contains(e.composedPath()[0] as Node)) {
      enterFocus(e as KeyboardEvent);
      return;
    }
    e.stopPropagation();
    const k = e as KeyboardEvent;
    if (k.type === 'keydown' && k.key === 'Enter' && !k.isComposing && e.composedPath()[0] === input) {
      e.preventDefault();
      void send();
    }
  };

  /**
   * F-21-AC12: Enter with the focus on nothing in particular (the page, the
   * video) puts it in the input; YouTube does nothing with that Enter
   * (measured: tests/e2e danmaku-say). On its own buttons, links and fields
   * Enter stays theirs.
   */
  const enterFocus = (k: KeyboardEvent) => {
    if (k.type !== 'keydown' || k.key !== 'Enter' || k.isComposing || k.repeat || k.ctrlKey || k.altKey || k.metaKey || k.shiftKey) return;
    if (!box || !shown || box.hidden || blocked || !box.getClientRects().length) return;
    if (!idle(k.composedPath()[0])) return;
    k.preventDefault();
    k.stopPropagation();
    input.focus();
  };

  const make = () => {
    const b = document.createElement('div');
    b.className = 'ytpp-dm-say';
    stampBtn = document.createElement('button');
    stampBtn.type = 'button';
    stampBtn.className = 'stamp';
    stampBtn.addEventListener('click', () => {
      stamp.refresh(deps.now());
      render();
      input.focus();
    });
    // F-21-AC10: post it as a plain comment, without a moment.
    const unstampBtn = document.createElement('button');
    unstampBtn.type = 'button';
    unstampBtn.className = 'unstamp';
    unstampBtn.textContent = '×';
    unstampBtn.setAttribute('aria-label', t('dm.say.unstamp'));
    unstampBtn.addEventListener('click', () => {
      stamp.drop();
      render();
      input.focus();
    });
    pill = document.createElement('span');
    pill.className = 'pill';
    pill.append(stampBtn, unstampBtn);
    input = document.createElement('input');
    input.type = 'text';
    input.enterKeyHint = 'send';
    input.addEventListener('input', () => {
      const v = clip(input.value);
      if (v !== input.value) input.value = v;
      stamp.input(v, deps.now());
      render();
    });
    input.addEventListener('focus', render);
    input.addEventListener('blur', render);
    left = document.createElement('span');
    left.className = 'left';
    sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'send';
    sendBtn.setAttribute('aria-label', t('dm.say.send'));
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', SEND_PATH);
    svg.append(path);
    waitEl = document.createElement('span');
    waitEl.className = 'wait';
    sendBtn.append(svg, waitEl);
    sendBtn.addEventListener('click', () => void send());
    b.append(pill, input, left, sendBtn);
    // In a popped-out window (F-11) the page's listeners are not there and
    // neither is ours on window: stopping here is enough.
    for (const type of KEY_EVENTS) b.addEventListener(type, onKey);
    for (const type of ['click', 'dblclick', 'mousedown'] as const) b.addEventListener(type, (e) => e.stopPropagation());
    // Pointer events: a disabled send button or input gets them too.
    b.addEventListener('pointerover', (e) => hover((e.target as Element).closest('.stamp, .unstamp, .left, .send') ?? b));
    b.addEventListener('pointerleave', () => hover(undefined));
    b.addEventListener('pointerdown', () => hover(undefined));
    return b;
  };

  /** F-21-AC5: hidden when the control bar has no room for it. */
  const fit = () => {
    if (!box) return;
    const bar = box.closest('.ytp-chrome-controls');
    const leftPart = bar?.querySelector<HTMLElement>('.ytp-left-controls');
    if (!leftPart) return;
    let used = 0;
    for (const c of leftPart.children) if (!c.classList.contains('ytp-chapter-container')) used += (c as HTMLElement).offsetWidth;
    const room = fits(leftPart.clientWidth, used, box.offsetWidth || 248, !box.hidden);
    if (box.hidden === room) {
      box.hidden = !room;
      holdBar();
      renderTip();
    }
  };

  /** Right after the danmaku button; YouTube may re-render the bar around it. */
  const ensure = () => {
    queued = false;
    if (!active) return;
    if (!shown) {
      box?.remove();
      hover(undefined);
      holdBar();
      return;
    }
    const btn = document.querySelector('#movie_player .ytpp-dm-btn');
    if (!btn) return;
    if (btn.nextElementSibling !== box) {
      box ??= make();
      btn.after(box);
      render();
      const bar = box.closest('.ytp-chrome-controls');
      ro?.disconnect();
      ro = new ResizeObserver(() => fit());
      if (bar) ro.observe(bar);
    }
    fit();
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(ensure);
  };
  const mo = new MutationObserver((r) => playerChromeChanged(r) && schedule());

  return {
    enable() {
      active = true;
      removeStyle = injectStyle('ytpp-dm-say', CSS);
      for (const type of KEY_EVENTS) window.addEventListener(type, onKey, true);
      cancelWait = whenElement('#movie_player', (p) => {
        mo.observe(p, { childList: true, subtree: true });
        ensure();
      });
    },
    disable() {
      active = false;
      cancelWait?.();
      mo.disconnect();
      ro?.disconnect();
      for (const type of KEY_EVENTS) window.removeEventListener(type, onKey, true);
      box?.remove();
      tip?.el.remove();
      box = tip = hovered = undefined;
      clearTimeout(waitTimer);
      shown = false;
      holdBar();
      removeStyle?.();
    },
    setShown(on) {
      if (on === shown) return;
      shown = on;
      ensure();
    },
    setBlocked(reason) {
      blocked = reason;
      render();
    },
    reset() {
      if (box) input.value = '';
      stamp.clear();
      render();
    },
    refresh() {
      render();
    },
  };
}
