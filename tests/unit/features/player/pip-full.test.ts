// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { pipFull, type PipFull } from '@/features/player/pip-full';

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const html = document.documentElement;
const back = vi.fn();
let sent: unknown[];
let full: PipFull;
let mq: EventTarget & { matches: boolean };
const key = (code: string) => document.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }));
const click = (sel: string, type = 'click') => document.querySelector(sel)!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));

beforeEach(() => {
  fakeBrowser.reset();
  back.mockReset();
  sent = [];
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((async (m: unknown) => void sent.push(m)) as never);
  mq = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal('matchMedia', () => mq);
  window.scrollTo = () => {};
  history.replaceState(null, '', '/watch?v=aaaaaaaaaaa');
  document.body.innerHTML = '<ytd-app></ytd-app><ytd-watch-flexy><div><div id="player-container"><div id="movie_player"><video></video><button class="ytp-fullscreen-button"></button></div></div></div></ytd-watch-flexy>';
  full = pipFull(log, back);
});
afterEach(() => {
  full.exit('test over');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('full screen from the small desktop window', () => {
  it('F-11-AC5 covers the watch page with the player and puts the browser window full screen', async () => {
    await full.enter();
    expect(full.active).toBe(true);
    expect(html.hasAttribute('data-ytpp-full')).toBe(true);
    expect(sent).toContainEqual({ type: 'YouTube+/window-fullscreen', on: true });
  });

  it('F-11-AC5 Esc, f, the button, a double click and leaving full screen all ask to go back', async () => {
    await full.enter();
    key('Escape');
    key('KeyF');
    click('.ytp-fullscreen-button');
    click('video', 'dblclick');
    mq.matches = false;
    mq.dispatchEvent(new Event('change'));
    expect(back.mock.calls.map((c) => c[0])).toEqual(['Esc', 'f', 'full screen button', 'double click', 'window left full screen']);
  });

  it('F-11-AC5 navigating away undoes it', async () => {
    await full.enter();
    document.dispatchEvent(new Event('yt-navigate-start'));
    expect(full.active).toBe(false);
    expect(html.hasAttribute('data-ytpp-full')).toBe(false);
    expect(sent.at(-1)).toEqual({ type: 'YouTube+/window-fullscreen', on: false });
    key('Escape');
    expect(back).not.toHaveBeenCalled();
  });
});
