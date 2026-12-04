// @vitest-environment happy-dom
// F-01-AC10 (D-046): the danmaku layer draws every frame only while a video
// plays under cards; paused, off the watch page or with nothing to show it
// only checks now and then, and playing or seeking wakes it at once.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_MS, overlay, type Overlay } from '@/features/danmaku/overlay';
import { DEFAULT_PARAMS } from '@/features/danmaku/params';
import type { Slot } from '@/features/danmaku/schedule';
import { comment } from './helpers';

const slot = (start: number): Slot => ({ start, kind: 'local', items: [comment(`at ${start}`, { id: `c${start}` })], durs: [10], extra: 0 });
let layer: Overlay;
let frames: number;
let video: HTMLVideoElement;

const setPlaying = (on: boolean) => {
  Object.defineProperty(video, 'paused', { configurable: true, get: () => !on });
  video.dispatchEvent(new Event(on ? 'play' : 'pause'));
};
/** Animation frames requested over one second. */
const framesInASecond = () => {
  frames = 0;
  vi.advanceTimersByTime(1000);
  return frames;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  const raf = window.requestAnimationFrame;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames++;
    return raf(cb);
  });
  history.replaceState(null, '', '/watch?v=vvvvvvvvvvv');
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  video = document.querySelector('video')!;
  Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 5 });
  layer = overlay();
  layer.setDisplay(DEFAULT_PARAMS.display, false, 'card');
  layer.setSlots('vvvvvvvvvvv', [slot(0), slot(20)]);
  layer.enable();
});
afterEach(() => {
  layer.disable();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('F-01-AC10 the danmaku layer idles', () => {
  it('F-01-AC10 every frame while playing', () => {
    setPlaying(true);
    expect(framesInASecond()).toBeGreaterThan(30);
  });

  it('F-01-AC10 paused: only the idle checks; playing again wakes it at once', () => {
    setPlaying(false);
    vi.advanceTimersByTime(100);
    expect(framesInASecond()).toBeLessThanOrEqual(Math.ceil(1000 / IDLE_MS) + 1);
    setPlaying(true);
    frames = 0;
    vi.advanceTimersByTime(20);
    expect(frames).toBeGreaterThan(0);
  });

  it('F-01-AC10 off the watch page, and with no cards: only the idle checks', () => {
    setPlaying(true);
    history.replaceState(null, '', '/');
    vi.advanceTimersByTime(100);
    expect(framesInASecond()).toBeLessThanOrEqual(Math.ceil(1000 / IDLE_MS) + 1);
    history.replaceState(null, '', '/watch?v=vvvvvvvvvvv');
    layer.setSlots('vvvvvvvvvvv', []);
    vi.advanceTimersByTime(100);
    expect(framesInASecond()).toBeLessThanOrEqual(Math.ceil(1000 / IDLE_MS) + 1);
  });

  it('F-01-AC10 turned off: nothing at all', () => {
    setPlaying(true);
    layer.disable();
    expect(framesInASecond()).toBe(0);
  });
});
