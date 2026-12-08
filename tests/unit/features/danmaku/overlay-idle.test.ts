// @vitest-environment happy-dom
// F-01-AC10 (D-046, D-047): the danmaku layer draws frame by frame only while
// a card fades in or out; otherwise it wakes for the next change or now and
// then; playing or seeking wakes it at once. Flying strips move by themselves.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_MS, overlay, type Overlay } from '@/features/danmaku/overlay';
import { DEFAULT_PARAMS } from '@/features/danmaku/params';
import type { Slot } from '@/features/danmaku/schedule';
import { comment } from './helpers';

const slot = (start: number): Slot => ({ start, kind: 'local', items: [comment(`at ${start}`, { id: `c${start}` })], durs: [10], extra: 0 });
let layer: Overlay;
let frames: number;
let video: HTMLVideoElement;
let now = 5;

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
  // cancel() rejects `finished`; browsers mark that handled, happy-dom does not.
  const animate = HTMLElement.prototype.animate;
  vi.spyOn(HTMLElement.prototype, 'animate').mockImplementation(function (this: HTMLElement, ...args) {
    const a = animate.apply(this, args);
    void a.finished.catch(() => {});
    return a;
  });
  history.replaceState(null, '', '/watch?v=vvvvvvvvvvv');
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  video = document.querySelector('video')!;
  // A laid-out player, so cards have room.
  const rect = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.id === 'movie_player' ? new DOMRect(0, 0, 1280, 720) : rect.call(this);
  });
  now = 5;
  Object.defineProperty(video, 'currentTime', { configurable: true, get: () => now });
  Object.defineProperty(video, 'readyState', { configurable: true, get: () => 4 });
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
  it('F-01-AC10 playing: every frame only while a card fades in or out', () => {
    setPlaying(true);
    vi.advanceTimersByTime(100);
    expect(framesInASecond()).toBeLessThanOrEqual(Math.ceil(1000 / IDLE_MS) + 1);
    now = 0.1; // fading in (fadeMs 250)
    vi.advanceTimersByTime(300);
    expect(framesInASecond()).toBeGreaterThan(30);
  });

  it('F-01-AC10 flying: the strips move by themselves; no frame-by-frame drawing', () => {
    layer.setDisplay(DEFAULT_PARAMS.display, false, 'fly');
    setPlaying(true);
    vi.advanceTimersByTime(100);
    expect(framesInASecond()).toBeLessThanOrEqual(Math.ceil(1000 / IDLE_MS) + 1);
  });

  it('F-01-AC10 paused: only the idle checks; playing again wakes it at once', () => {
    setPlaying(false);
    vi.advanceTimersByTime(100);
    expect(framesInASecond()).toBeLessThanOrEqual(Math.ceil(1000 / IDLE_MS) + 1);
    frames = 0;
    setPlaying(true);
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
