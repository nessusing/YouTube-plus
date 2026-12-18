import { describe, expect, it } from 'vitest';
import { END_WAIT_MS, LOAD_WAIT_MS, ScrollPlan, pointerInBox, type ScrollView } from '@/features/player/related-scroll-core';
import { DEFAULT_SETTINGS, withDefaults } from '@/core/settings';

const view = (top: number, more = false, height = 3000, client = 800): ScrollView => ({ top, height, client, loading: more });

describe('ScrollPlan (F-24)', () => {
  it('F-24-AC2 moves up at the set speed in pixels per second', () => {
    const p = new ScrollPlan(30);
    expect(p.tick(view(0), 1000)).toEqual({ kind: 'move', top: 0 }); // first tick only sets the clock
    let top = 0;
    for (let t = 1100; t <= 1500; t += 100) {
      const s = p.tick(view(top), t);
      if (s.kind === 'move') top = s.top;
    }
    expect(top).toBeCloseTo(15);
  });

  it('F-24-AC2 keeps sub-pixel progress even when the page rounds scrollTop', () => {
    const p = new ScrollPlan(30);
    p.tick(view(0), 0);
    let top = 0;
    for (let t = 16; t <= 1008; t += 16) {
      const s = p.tick(view(Math.floor(top)), t);
      if (s.kind === 'move') top = s.top;
    }
    expect(top).toBeGreaterThan(29);
    expect(top).toBeLessThan(31);
  });

  it('F-24-AC3 picks up from where the user scrolled to', () => {
    const p = new ScrollPlan(30);
    p.tick(view(0), 0);
    p.tick(view(0), 100);
    const s = p.tick(view(900), 200); // the user wheeled down to 900
    expect(s).toEqual({ kind: 'move', top: 903 });
  });

  it('F-24-AC3 a long gap (paused, hidden tab) does not jump', () => {
    const p = new ScrollPlan(30);
    p.tick(view(0), 0);
    const s = p.tick(view(0), 60_000);
    expect(s.kind).toBe('move');
    expect((s as { top: number }).top).toBeLessThan(5);
  });

  it('F-24-AC4 waits at the end while YouTube is loading more', () => {
    const p = new ScrollPlan(30);
    p.tick(view(2200, true), 0);
    expect(p.tick(view(2200, true), END_WAIT_MS + 100).kind).toBe('wait');
  });

  it('F-24-AC4 goes back to the first item when nothing more comes', () => {
    const p = new ScrollPlan(30);
    expect(p.tick(view(2200), 0).kind).toBe('wait');
    expect(p.tick(view(2200), END_WAIT_MS - 100).kind).toBe('wait');
    expect(p.tick(view(2200), END_WAIT_MS + 1).kind).toBe('loop');
  });

  it('F-24-AC4 gives up on a load that never finishes', () => {
    const p = new ScrollPlan(30);
    p.tick(view(2200, true), 0);
    expect(p.tick(view(2200, true), LOAD_WAIT_MS + 1).kind).toBe('loop');
  });

  it('F-24-AC4 new items reset the wait and scrolling goes on', () => {
    const p = new ScrollPlan(30);
    p.tick(view(2200), 0);
    p.tick(view(2200), END_WAIT_MS - 100);
    const s = p.tick(view(2200, false, 5000), END_WAIT_MS - 50);
    expect(s.kind).toBe('move');
    expect(p.tick(view(2200, false, 5000), END_WAIT_MS + 1).kind).toBe('move');
  });

  it('F-24-AC5 reset starts the clock over', () => {
    const p = new ScrollPlan(30);
    p.tick(view(0), 0);
    p.reset();
    expect(p.tick(view(0), 5000)).toEqual({ kind: 'move', top: 0 });
  });

  it('F-24-AC2 speed can change on the fly', () => {
    const p = new ScrollPlan(30);
    p.tick(view(0), 0);
    p.setSpeed(100);
    expect(p.tick(view(0), 100)).toEqual({ kind: 'move', top: 10 });
  });
});

describe('watch settings (F-24, F-25)', () => {
  it('F-25-AC7 the From chip is on by default and can be turned off', () => {
    expect(DEFAULT_SETTINGS.watch.fromChip).toBe(true);
    expect(withDefaults({ watch: { fromChip: false } }).watch.fromChip).toBe(false);
  });

  it('F-24-AC2 auto-scroll is on at 30 px/s by default', () => {
    expect(DEFAULT_SETTINGS.watch).toEqual({ autoScroll: true, scrollSpeed: 30, fromChip: true });
    expect(withDefaults(undefined).watch).toEqual({ autoScroll: true, scrollSpeed: 30, fromChip: true });
  });

  it('F-24-AC2 keeps stored values and drops bad speeds', () => {
    expect(withDefaults({ watch: { autoScroll: false, scrollSpeed: 80 } }).watch).toEqual({ autoScroll: false, scrollSpeed: 80, fromChip: true });
    expect(withDefaults({ watch: { scrollSpeed: 0 } }).watch.scrollSpeed).toBe(30);
    expect(withDefaults({ watch: { scrollSpeed: 'x' as never } }).watch.scrollSpeed).toBe(30);
  });
});

describe('pointerInBox (F-24-AC3)', () => {
  const col = { left: 1015, top: 56, right: 1400, bottom: 1000 };
  it('F-24-AC3 a pointer over the column counts even when something else (the hover preview) is on top of it', () => {
    expect(pointerInBox({ x: 1207, y: 528 }, col)).toBe(true);
    expect(pointerInBox({ x: 1015, y: 56 }, col)).toBe(true);
  });
  it('F-24-AC3 a pointer outside the column, or gone from the page, does not', () => {
    expect(pointerInBox({ x: 200, y: 500 }, col)).toBe(false);
    expect(pointerInBox({ x: 1400, y: 500 }, col)).toBe(false);
    expect(pointerInBox({ x: 1207, y: 1000 }, col)).toBe(false);
    expect(pointerInBox(null, col)).toBe(false);
    expect(pointerInBox({ x: 1207, y: 528 }, null)).toBe(false);
  });
});
