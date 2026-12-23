// @vitest-environment happy-dom
// F-11: the player moves into a Document PiP window and back again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { MINI_BAR_TAG, PIP_ATTR, PIP_CMD_EVENT, PIP_SIZE_KEY, PIP_VID_ATTR } from '@/features/player/consts';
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

  it('F-11-AC2 from the watch page: the miniplayer button ignored the first time is pressed again', async () => {
    history.replaceState(null, '', '/watch?v=aaaaaaaaaaa');
    document.body.innerHTML = '<ytd-app><ytd-watch-flexy><div id="movie_player"><video></video><button class="ytp-miniplayer-button"></button></div></ytd-watch-flexy><ytd-miniplayer></ytd-miniplayer></ytd-app>';
    let clicks = 0;
    document.querySelector('.ytp-miniplayer-button')!.addEventListener('click', () => {
      if (++clicks < 2) return;
      document.querySelector('ytd-miniplayer')!.append(document.getElementById('movie_player')!);
      document.querySelector('ytd-app')!.setAttribute('miniplayer-is-active', '');
    });
    const w = fakeWindow();
    press();
    answer(w);
    await vi.waitFor(() => expect(w.document.querySelector('#movie_player')).not.toBeNull(), { timeout: 3000 });
    expect(clicks).toBe(2);
  });

  describe('from the page', () => {
    let w: ReturnType<typeof fakeWindow>;
    const popped = () => w.document.querySelector('#movie_player') !== null;
    beforeEach(async () => {
      history.replaceState(null, '', '/');
      w = fakeWindow();
      press();
      answer(w);
      await tick();
      expect(popped()).toBe(true);
    });
    const back = () => {
      expect(popped()).toBe(false);
      expect(player()?.parentElement?.id).toBe('home');
      expect(w.close).toHaveBeenCalled();
    };

    it('F-11-AC4 the bar that stands in for the miniplayer brings it back', () => {
      document.querySelector<HTMLElement>(MINI_BAR_TAG)!.click();
      back();
    });

    it('F-11-AC4 going to a watch page brings it back; to any other page it plays on in the window', () => {
      const go = (url: string) => document.dispatchEvent(new CustomEvent('yt-navigate-start', { detail: { url } }));
      go('/feed/subscriptions');
      expect(popped()).toBe(true);
      go('/watch?v=bbbbbbbbbbb');
      back();
    });

    it('F-11-AC4 the back button: to the video playing it comes back, to another one it plays on in the window', () => {
      const stop = new AbortController();
      document.addEventListener(PIP_CMD_EVENT, () => document.documentElement.setAttribute(PIP_VID_ATTR, 'aaaaaaaaaaa'), { signal: stop.signal });
      const backTo = (url: string) => {
        history.replaceState(null, '', url);
        window.dispatchEvent(new PopStateEvent('popstate'));
      };
      backTo('/watch?v=bbbbbbbbbbb');
      expect(popped()).toBe(true);
      backTo('/watch?v=aaaaaaaaaaa');
      back();
      stop.abort();
    });
  });
});
