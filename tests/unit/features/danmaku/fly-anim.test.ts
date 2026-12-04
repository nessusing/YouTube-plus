// @vitest-environment happy-dom
// D-047, F-01-AC10: flying strips (F-12-AC13) are moved by the browser; the
// script only puts them where video time says when they go in, on pause, seek,
// speed change, and when they drift. Cards: frame by frame only while fading.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changeIn, nextStartIn } from '@/features/danmaku/frame';
import type { FlyItem } from '@/features/danmaku/fly';
import { FlyView, LOOKAHEAD_SEC } from '@/features/danmaku/fly-view';
import { DEFAULT_PARAMS } from '@/features/danmaku/params';
import type { Slot } from '@/features/danmaku/schedule';
import { comment } from './helpers';

/** A stand-in for the browser's Animation: records what the view asks of it. */
class FakeAnim {
  currentTime: number | null = 0;
  playbackRate = 1;
  playState: 'running' | 'paused' | 'idle' = 'running';
  constructor(public keyframes: Keyframe[], public opts: KeyframeAnimationOptions) {}
  play() { this.playState = 'running'; }
  pause() { this.playState = 'paused'; }
  cancel() { this.playState = 'idle'; }
}
let anims: FakeAnim[];

const item = (id: string, start: number, cross = 8): FlyItem => ({ c: comment(`text ${id}`, { id }), start, cross, row: 0, kind: 'local' });
const o = (more: object = {}) => ({ p: { ...DEFAULT_PARAMS.display, flyRows: 3 }, width: 800, height: 450, top: 10, ...more });
const strips = (v: FlyView) => v.host.shadowRoot!.querySelectorAll('.strip').length;

beforeEach(() => {
  anims = [];
  HTMLElement.prototype.animate = function (k: Keyframe[], opts: KeyframeAnimationOptions) {
    const a = new FakeAnim(k, opts);
    anims.push(a);
    return a as unknown as Animation;
  } as typeof HTMLElement.prototype.animate;
});

describe('D-047 flying strips run on their own', () => {
  it('F-01-AC10 one animation per strip, right edge to fully out at the left, at the video time into it', () => {
    const v = new FlyView();
    const items = [item('a', 0), item('b', 30)];
    v.draw(items, 2, o({ running: true }));
    expect(anims).toHaveLength(1);
    const [a] = anims;
    expect(a!.opts).toMatchObject({ easing: 'linear', fill: 'both' });
    expect(String(a!.keyframes[0]!.transform)).toMatch(/^translate\(800px, 0px\)/);
    expect(String(a!.keyframes[1]!.transform)).toMatch(/^translate\(-\d+(\.\d+)?px, 0px\)/);
    expect(a!.currentTime).toBe(2000);
    expect(a!.playState).toBe('running');
  });

  it('F-01-AC10 running: left alone while close to video time; put back when it drifts (seek, stall)', () => {
    const v = new FlyView();
    const items = [item('a', 0)];
    v.draw(items, 2, o({ running: true }));
    const a = anims[0]!;
    a.currentTime = 2240; // the browser moved it on
    v.draw(items, 2.25, o({ running: true }));
    expect(a.currentTime).toBe(2240);
    v.draw(items, 5, o({ running: true }));
    expect(a.currentTime).toBe(5000);
    expect(anims).toHaveLength(1);
  });

  it('F-01-AC10 paused: stopped exactly at video time; speed follows the video', () => {
    const v = new FlyView();
    const items = [item('a', 0)];
    v.draw(items, 2, o({ running: true, rate: 2 }));
    const a = anims[0]!;
    expect(a.playbackRate).toBe(2);
    v.draw(items, 2.1, o({ running: false, rate: 2 }));
    expect(a.playState).toBe('paused');
    expect(a.currentTime).toBeCloseTo(2100);
  });

  it('F-01-AC10 running, a strip about to enter goes in early, off to the right; paused it does not', () => {
    const v = new FlyView();
    const items = [item('a', 10)];
    v.draw(items, 10 - LOOKAHEAD_SEC / 2, o({ running: true }));
    expect(strips(v)).toBe(1);
    expect(anims[0]!.currentTime).toBeLessThan(0);
    const w = new FlyView();
    w.draw(items, 10 - LOOKAHEAD_SEC / 2, o({ running: false }));
    expect(strips(w)).toBe(0);
  });

  it('F-01-AC10 a strip that has left is removed with its animation', () => {
    const v = new FlyView();
    const items = [item('a', 0, 2)];
    v.draw(items, 1, o({ running: true }));
    v.draw(items, 60, o({ running: true }));
    expect(strips(v)).toBe(0);
    expect(anims[0]!.playState).toBe('idle');
  });
});

describe('D-047 cards: when the next change comes', () => {
  const slot = (start: number, durs: number[]): Slot => ({ start, kind: 'local', items: durs.map((_, i) => comment(`c${i}`, { id: `c${i}` })), durs, extra: 0 });
  const one = () => 1;

  it('F-01-AC10 0 while fading; else the time to the next fade, screen or comment', () => {
    const s = slot(0, [4, 6]);
    expect(changeIn(s, 0.1, one, 0.25)).toBe(0);
    expect(changeIn(s, 1, one, 0.25)).toBeCloseTo(2.75); // fade-out of the first at 3.75
    expect(changeIn(s, 3.9, one, 0.25)).toBe(0);
    expect(changeIn(s, 5, (i) => (i === 1 ? 3 : 1), 0.25)).toBeCloseTo(1); // second comment's next screen at 4 + 2
    expect(changeIn(s, 11, one, 0.25)).toBe(Infinity);
  });

  it('F-01-AC10 the next card to start', () => {
    const slots = [slot(2, [3]), slot(10, [3])];
    expect(nextStartIn(slots, 0)).toBe(2);
    expect(nextStartIn(slots, 4)).toBe(6);
    expect(nextStartIn(slots, 11)).toBe(Infinity);
  });
});
