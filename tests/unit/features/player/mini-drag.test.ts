// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { MINI_POS_KEY, miniDrag } from '@/features/player/mini-drag';

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const html = document.documentElement;
const tick = () => new Promise((r) => setTimeout(r, 60));
const at = () => [html.style.getPropertyValue('--ytpp-mini-x'), html.style.getPropertyValue('--ytpp-mini-y')];
const pointer = (el: Element, type: string, x: number, y: number) =>
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: x, clientY: y }));
const video = () => document.querySelector('video')!;
let drag: ReturnType<typeof miniDrag>;

async function move(from: [number, number], to: [number, number], el: Element = video()) {
  pointer(el, 'pointerdown', ...from);
  pointer(el, 'pointermove', ...to);
  pointer(el, 'pointerup', ...to);
  await tick();
}

beforeEach(async () => {
  fakeBrowser.reset();
  document.body.innerHTML = '<div id="masthead-container"></div><ytd-app miniplayer-is-active></ytd-app><ytd-miniplayer><ytd-miniplayer-player-container><video></video></ytd-miniplayer-player-container><button class="x"></button></ytd-miniplayer>';
  Object.defineProperty(html, 'clientWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.id === 'masthead-container' ? new DOMRect(0, 0, 1600, 56) : new DOMRect(600, 400, 400, 225);
  });
  drag = miniDrag(log);
  drag.enable();
  await tick();
});
afterEach(() => {
  drag.disable();
  vi.restoreAllMocks();
});

describe('dragging the miniplayer', () => {
  it('F-07-AC2 stays where it is let go when no edge is near, and the place is kept', async () => {
    await move([700, 500], [750, 520]);
    expect(at()).toEqual(['650px', '420px']);
    expect((await fakeBrowser.storage.local.get(MINI_POS_KEY))[MINI_POS_KEY]).toBeDefined();
  });

  it('F-07-AC2 near an edge it snaps to it', async () => {
    await move([700, 500], [110, 500]); // let go at 10, 400
    expect(at()).toEqual(['16px', '400px']);
    await move([700, 500], [110, 175]); // 10, 75: near two edges, below the top bar
    expect(at()).toEqual(['16px', '72px']);
  });

  it('F-07-AC2 a press that barely moves, or one outside the picture, drags nothing', async () => {
    await move([700, 500], [702, 501]);
    await move([700, 500], [900, 700], document.querySelector('.x')!);
    expect(at()).toEqual(['', '']);
  });

  it('F-07-AC3 turned off and on again the saved place comes back; reset forgets it', async () => {
    await move([700, 500], [750, 520]);
    drag.disable();
    expect(at()).toEqual(['', '']);
    drag.enable();
    await tick();
    expect(at()[0]).not.toBe('');
    await drag.reset();
    await tick();
    expect(at()).toEqual(['', '']);
  });
});
