// Flying style (F-12), the drawing side: single-line pills crossing the
// player from right to left in lanes from the top. Shared by the player
// overlay and the options page preview; drawn from video time every frame.

import { AVATAR_CSS, MINE_RING, commentNodes, fontPx, LINE_HEIGHT, sourceLabel } from './card-view';
import { assignLanes, estimateFlyWidth, type FlyItem, flySec, ITEM_GAP, xAt } from './fly';
import type { DisplayParams } from './params';
import { PLAYER_FONT } from '@/core/fonts';

const CSS = `
:host { all: initial; position: absolute; inset: 0; overflow: hidden; pointer-events: none; z-index: 40; }
.lanes { position: absolute; left: 0; right: 0; top: 0; transition: transform 200ms ease; }
.strip {
  position: absolute; left: 0; top: 0; box-sizing: border-box; white-space: nowrap; color: #fff;
  font-family: ${PLAYER_FONT};
  padding: 0.2em 0.75em; border-radius: 999px; will-change: transform;
}
.strip.mine { box-shadow: ${MINE_RING}; }
.handle { opacity: 0.72; font-weight: 500; margin-right: 0.45em; }
${AVATAR_CSS}
.strip img:not(.avatar) { height: 1em; width: auto; vertical-align: -0.15em; }
.src { margin-left: 0.6em; font-size: 0.7em; opacity: 0.8; }
`;

/** Space between lanes, in em. */
const LANE_GAP = 0.3;
/** Share of the player's height the lanes may take, from the top. */
const MAX_AREA = 0.85;

export interface FlyDrawOptions {
  p: DisplayParams;
  width: number;
  height: number;
  /** Top of the first lane. */
  top: number;
  debug?: boolean;
  /** The video is playing (not paused or buffering): the strips move on their own (D-047). */
  running?: boolean;
  /** Playback speed. */
  rate?: number;
}

/** Strips go in this long (real time) before they enter, so the 250 ms checks never miss one. */
export const LOOKAHEAD_SEC = 0.5;
/** Moving on their own, the strips may be this far from video time before they are put back. */
const DRIFT_MS = 120;

/** Put a strip's animation at video time `ms` into it; running, let it go and correct only real drift (seeks, stalls). */
function sync(a: Animation, ms: number, running: boolean, rate: number): void {
  if (a.playbackRate !== rate) a.playbackRate = rate;
  const now = Number(a.currentTime ?? 0);
  if (!running) {
    if (a.playState !== 'paused') a.pause();
    if (Math.abs(now - ms) > 0.5) a.currentTime = ms;
    return;
  }
  if (a.playState !== 'running') {
    a.play();
    a.currentTime = ms;
  } else if (Math.abs(now - ms) > DRIFT_MS) a.currentTime = ms;
}

export class FlyView {
  readonly host: HTMLElement;
  private readonly lanesEl: HTMLElement;
  private readonly els = new Map<string, HTMLElement>();
  /** Each strip's move across, run by the browser (D-047). */
  private readonly anims = new Map<string, Animation>();
  private plan?: { items: FlyItem[]; key: string; lanes: number[]; widths: number[]; maxSec: number };
  /** The strips' background as last written (F-01-AC10: not rewritten every frame). */
  private bg = '';
  private top = '';

  constructor(private readonly doc: Document = document) {
    this.host = doc.createElement('div');
    const root = this.host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = CSS;
    this.lanesEl = doc.createElement('div');
    this.lanesEl.className = 'lanes';
    root.append(style, this.lanesEl);
  }

  /** Remove every comment (nothing to show). */
  clear(): void {
    for (const el of this.els.values()) el.remove();
    for (const a of this.anims.values()) a.cancel();
    this.els.clear();
    this.anims.clear();
  }

  draw(items: FlyItem[], t: number, o: FlyDrawOptions): void {
    if (!items.length || !o.width) {
      this.clear();
      return;
    }
    const font = fontPx(o.height, o.p);
    const laneH = font * (LINE_HEIGHT + 0.4 + LANE_GAP);
    // As many lanes as asked for (F-12-AC13), as far as the player has room.
    const lanes = Math.max(1, Math.min(Math.round(o.p.flyRows), Math.floor((o.height * MAX_AREA) / laneH)));
    const plan = this.planFor(items, o.width, font, lanes, !!o.debug);
    const top = `translateY(${o.top}px)`;
    if (top !== this.top) this.lanesEl.style.transform = this.top = top;
    const bg = `rgba(8, 8, 8, ${o.p.bgOpacity})`;
    if (bg !== this.bg) {
      this.bg = bg;
      for (const el of this.els.values()) el.style.background = bg;
    }

    // Items are sorted by start; the ones on screen started within maxSec.
    // Running, those about to enter go in already, waiting off the right edge.
    const running = !!o.running;
    const rate = o.rate ?? 1;
    const until = t + (running ? LOOKAHEAD_SEC * rate : 0);
    let hi = items.length;
    let lo = 0;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid]!.start <= until) lo = mid + 1;
      else hi = mid;
    }
    const live = new Set<string>();
    for (let i = lo - 1; i >= 0 && items[i]!.start >= t - plan.maxSec; i--) {
      const it = items[i]!;
      const lane = plan.lanes[i]!;
      const w = plan.widths[i]!;
      const sec = flySec(it, w, o.width);
      if (lane < 0 || it.start + sec <= t) continue;
      if (!running && it.start > t) continue;
      const id = `${it.c.id}@${it.start}`;
      let el = this.els.get(id);
      if (!el) {
        // Font size is in the plan's key: a new size clears every strip.
        el = this.strip(it, !!o.debug);
        this.style(el, font);
        el.style.background = bg;
        this.lanesEl.append(el);
        this.els.set(id, el);
      }
      live.add(id);
      const y = lane * laneH;
      if (typeof el.animate !== 'function') {
        el.style.transform = `translate(${xAt(it, t, o.width).toFixed(1)}px, ${y}px)`;
        continue;
      }
      let a = this.anims.get(id);
      if (!a) {
        // Right edge to fully out at the left, at its speed: xAt over time (F-12-AC13).
        a = el.animate([{ transform: `translate(${o.width}px, ${y}px)` }, { transform: `translate(${-w}px, ${y}px)` }],
          { duration: sec * 1000, easing: 'linear', fill: 'both' });
        a.pause();
        this.anims.set(id, a);
      }
      sync(a, (t - it.start) * 1000, running, rate);
    }
    for (const [id, el] of this.els) {
      if (live.has(id)) continue;
      el.remove();
      this.els.delete(id);
      this.anims.get(id)?.cancel();
      this.anims.delete(id);
    }
  }

  private strip(it: FlyItem, debug: boolean, measure = false): HTMLElement {
    const el = this.doc.createElement('div');
    el.className = it.c.mine ? 'strip mine' : 'strip';
    el.append(...commentNodes(this.doc, it.c, measure));
    if (debug) el.append(Object.assign(this.doc.createElement('span'), { className: 'src', textContent: sourceLabel(it) }));
    return el;
  }

  private style(el: HTMLElement, font: number): void {
    el.style.fontSize = `${font}px`;
    el.style.lineHeight = `${font * LINE_HEIGHT}px`;
  }

  /** Widths and lanes, once per timeline, size and lane count. */
  private planFor(items: FlyItem[], width: number, font: number, lanes: number, debug: boolean) {
    const key = `${Math.round(width)}|${font}|${lanes}|${debug}`;
    if (this.plan?.items === items && this.plan.key === key) return this.plan;
    // All in one go, hidden: one layout for the lot. The estimate stands in where nothing is laid out.
    const probes = items.map((it) => {
      const el = this.strip(it, debug, true);
      this.style(el, font);
      el.style.visibility = 'hidden';
      return el;
    });
    this.lanesEl.append(...probes);
    const widths = probes.map((el, i) => el.offsetWidth || estimateFlyWidth(items[i]!.c, font));
    for (const el of probes) el.remove();
    const laneOf = assignLanes(items, widths, width, lanes, font * ITEM_GAP);
    const maxSec = items.reduce((m, it, i) => Math.max(m, flySec(it, widths[i]!, width)), 0);
    this.clear();
    this.plan = { items, key, lanes: laneOf, widths, maxSec };
    return this.plan;
  }
}
