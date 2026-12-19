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
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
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

describe('F-24-AC3 wheel over a preview outside the column DOM', () => {
  let list: HTMLElement;
  beforeEach(() => {
    history.replaceState(null, '', '/watch');
    document.body.innerHTML = `
      <ytd-watch-flexy is-two-columns_>
        <div id="secondary"><div id="secondary-inner"><div id="related" style="overflow-y:auto"></div></div></div>
      </ytd-watch-flexy>
      <ytd-video-preview><video></video></ytd-video-preview>`;
    list = document.getElementById('related')!;
    Object.defineProperty(list, 'clientHeight', { value: 650 });
    Object.defineProperty(list, 'scrollHeight', { value: 3000 });
    vi.spyOn(document.getElementById('secondary')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(900, 56, 400, 700));
  });

  function wheel(init: WheelEventInit = {}) {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120, ...init });
    Object.assign(event, { clientX: 950, clientY: 200, ...init });
    document.querySelector('video')!.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('F-24-AC3 forwards pixels, lines and pages to the list, not the document', () => {
    expect(wheel()).toBe(true);
    expect(list.scrollTop).toBe(120);
    expect(wheel({ deltaMode: WheelEvent.DOM_DELTA_LINE, deltaY: -2 })).toBe(true);
    expect(list.scrollTop).toBe(40);
    expect(wheel({ deltaMode: WheelEvent.DOM_DELTA_PAGE, deltaY: 1 })).toBe(true);
    expect(list.scrollTop).toBe(690);
  });

  it.each([
    { ctrlKey: true },
    { shiftKey: true },
    { deltaX: 120, deltaY: 0 },
    { deltaX: 120, deltaY: 2 },
    { clientX: 200 },
  ])('F-24-AC3 leaves browser gestures and events outside the column alone: %o', (init) => {
    expect(wheel(init)).toBe(false);
    expect(list.scrollTop).toBe(0);
  });

  it('F-24-AC3 stops forwarding when disabled', () => {
    part.disable();
    expect(wheel()).toBe(false);
    expect(list.scrollTop).toBe(0);
  });

  it('F-24-AC3 a wheel before the first mousemove holds the list until the pointer leaves', () => {
    wheel();
    vi.advanceTimersByTime(500);
    expect(list.scrollTop).toBe(120);
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 300 }));
    vi.advanceTimersByTime(500);
    expect(list.scrollTop).toBeGreaterThan(120);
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
