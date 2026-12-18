// @vitest-environment happy-dom
// F-01-AC10 (D-046): the related list's auto-scroll (F-24) draws every frame
// only while it moves the list; on other pages it only checks now and then.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_MS, SCROLL_SLACK_PX, relatedScroll, type RelatedScroll } from '@/features/player/related-scroll';
import type { Logger } from '@/core/log';

const log = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;
let frames = 0;
let part: RelatedScroll;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  const raf = window.requestAnimationFrame;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames++;
    return raf(cb);
  });
  history.replaceState(null, '', '/');
  document.body.innerHTML = '<ytd-app></ytd-app>';
  part = relatedScroll(log);
  part.enable();
});
afterEach(() => {
  part.disable();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('F-01-AC10 the related list auto-scroll idles', () => {
  it('F-01-AC10 off the watch page: only the idle checks; turned off: nothing', () => {
    vi.advanceTimersByTime(100);
    frames = 0;
    vi.advanceTimersByTime(1000);
    expect(frames).toBeLessThanOrEqual(Math.ceil(1000 / IDLE_MS) + 1);
    part.disable();
    frames = 0;
    vi.advanceTimersByTime(1000);
    expect(frames).toBe(0);
  });
});

describe('F-24-AC8 the page stays scrollable so the comments load', () => {
  it('F-24-AC8 the left column keeps spare height below the window-high right column, in the two-column layout only', () => {
    const css = document.getElementById('ytpp-related-scroll')!.textContent!;
    const rule = css.match(/ytd-watch-flexy\[is-two-columns_\]:not\(\[theater\]\):not\(\[fullscreen\]\) #primary \{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain(`min-height: calc(100vh - var(--ytd-masthead-height, 56px) + ${SCROLL_SLACK_PX}px)`);
    expect(SCROLL_SLACK_PX).toBeGreaterThanOrEqual(20);
    expect(SCROLL_SLACK_PX).toBeLessThanOrEqual(100); // spare height must stay small: nothing but a short scroll
  });
});
