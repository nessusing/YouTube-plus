// @vitest-environment happy-dom
// F-11: the player moves into a Document PiP window and back again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { PIP_ATTR, PIP_SIZE_KEY } from '@/features/player/consts';
import { pip, type Pip } from '@/features/player/pip';

vi.mock('@/core/notify', () => import('../../../support/toasts'));

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const tick = () => new Promise((r) => setTimeout(r, 20));

function fakeWindow() {
  const doc = document.implementation.createHTMLDocument();
  const w = Object.assign(new EventTarget(), {
    document: doc,
    closed: false,
    innerWidth: 400,
    innerHeight: 225,
    close: vi.fn(() => { w.closed = true; }),
    requestAnimationFrame: (f: FrameRequestCallback) => requestAnimationFrame(f),
  });
  return w;
}

let part: Pip;
let answer: (w: ReturnType<typeof fakeWindow>) => void;
const requestWindow = vi.fn(() => new Promise((r) => { answer = r as typeof answer; }));
const press = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyI', key: 'I', shiftKey: true, bubbles: true }));
const player = () => document.getElementById('movie_player') ?? undefined;

beforeEach(() => {
  fakeBrowser.reset();
  requestWindow.mockClear();
  vi.stubGlobal('documentPictureInPicture', { requestWindow, window: null });
  document.body.innerHTML = '<ytd-app miniplayer-is-active><ytd-miniplayer><div id="home"><div id="movie_player"><video></video></div></div></ytd-miniplayer></ytd-app>';
  part = pip(log);
  part.setShortcut('Shift+I');
  part.enable();
});
afterEach(() => {
  part.disable();
  vi.unstubAllGlobals();
});

describe('popping out and back', () => {
  it('F-11-AC2 the shortcut moves the whole player into the window; again, back where it was', async () => {
    const w = fakeWindow();
    press();
    answer(w);
    await tick();
    expect(w.document.querySelector('#movie_player')).not.toBeNull();
    expect(document.documentElement.hasAttribute(PIP_ATTR)).toBe(true);
    press();
    expect(document.querySelector('#home > #movie_player')).not.toBeNull();
    expect(w.close).toHaveBeenCalled();
    expect(document.documentElement.hasAttribute(PIP_ATTR)).toBe(false);
  });

  it('F-07-AC3 F-11-AC2 the first window takes the miniplayer\'s size and keeps asking for it', async () => {
    press();
    answer(fakeWindow());
    await tick();
    expect((await fakeBrowser.storage.local.get(PIP_SIZE_KEY))[PIP_SIZE_KEY]).toEqual({ width: 400, height: 225 });
    press();
    press();
    expect(requestWindow).toHaveBeenLastCalledWith(expect.objectContaining({ width: 400, height: 225 }));
  });

  it('F-11-AC1 turned off while the window is opening: no empty window is left', async () => {
    const w = fakeWindow();
    press();
    part.disable();
    answer(w);
    await tick();
    expect(w.close).toHaveBeenCalled();
    expect(player()?.parentElement?.id).toBe('home');
  });
});
