// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLang, t } from '@/core/i18n';
import { floatPlayer, type FloatPlayer } from '@/features/player/float';

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const html = document.documentElement;
const floating = () => html.hasAttribute('data-ytpp-float');
const flexy = () => document.querySelector('ytd-watch-flexy')!;
const frame = () => new Promise((r) => setTimeout(r, 40));
const x = () => parseInt(html.style.getPropertyValue('--ytpp-float-x'), 10);

/** How far the player's place in the page is scrolled: its top. */
let top = 100;
let p: FloatPlayer;
let width = 1600;
const resized = vi.fn();

async function scroll(to: number) {
  top = to;
  window.dispatchEvent(new Event('scroll'));
  await frame();
}

beforeEach(async () => {
  fakeBrowser.reset();
  setLang('en');
  top = 100;
  width = 1600;
  history.replaceState(null, '', '/watch?v=aaaaaaaaaaa');
  document.body.innerHTML = '<div id="masthead-container"></div><ytd-watch-flexy><div id="place"><div id="player-container"><div id="movie_player"><video></video></div></div></div></ytd-watch-flexy>';
  Object.defineProperty(html, 'clientWidth', { configurable: true, get: () => width });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.id === 'masthead-container') return new DOMRect(0, 0, width, 56);
    if (this.id === 'place') return new DOMRect(0, top, 1000, 560);
    return new DOMRect(0, 0, 400, 225);
  });
  window.addEventListener('resize', resized);
  p = floatPlayer(log);
  p.enable();
  await frame();
});
afterEach(() => {
  p.disable();
  window.removeEventListener('resize', resized);
  vi.restoreAllMocks();
});

describe('the small window on the watch page', () => {
  it('F-08-AC1 floats when scrolled away and comes back', async () => {
    expect(floating()).toBe(false);
    await scroll(-400);
    expect(floating()).toBe(true);
    await scroll(100);
    expect(floating()).toBe(false);
  });

  it('F-08-AC1 full screen is left alone, entering and leaving', async () => {
    await scroll(-400);
    flexy().setAttribute('fullscreen', '');
    document.dispatchEvent(new Event('fullscreenchange'));
    await frame();
    expect(floating()).toBe(false);
    flexy().removeAttribute('fullscreen');
    document.dispatchEvent(new Event('fullscreenchange'));
    await frame();
    expect(floating()).toBe(true);
  });

  it('F-08-AC1 another video: the window goes while the page changes, and the new player is judged afresh', async () => {
    await scroll(-400);
    document.dispatchEvent(new Event('yt-navigate-start'));
    expect(floating()).toBe(false);
    // Not back up meanwhile, though the old place is still scrolled away.
    await new Promise((r) => setTimeout(r, 500));
    expect(floating()).toBe(false);
    document.dispatchEvent(new Event('yt-navigate-finish'));
    await frame();
    expect(floating()).toBe(true);
    document.dispatchEvent(new Event('yt-navigate-start'));
    top = 100;
    document.dispatchEvent(new Event('yt-navigate-finish'));
    await frame();
    expect(floating()).toBe(false);
  });

  it('F-08-AC1 a video sized for the big page while floating is fitted again', async () => {
    await scroll(-400);
    await new Promise((r) => setTimeout(r, 450));
    resized.mockClear();
    const video = document.querySelector('video')!;
    video.getBoundingClientRect = () => new DOMRect(0, 0, 900, 506);
    video.style.width = '900px';
    await frame();
    expect(resized).toHaveBeenCalled();
  });

  it('F-08-AC1 a smaller browser window keeps the small window inside it', async () => {
    await scroll(-400);
    const before = x();
    width = 900;
    window.dispatchEvent(new Event('resize'));
    await frame();
    expect(x()).toBeLessThan(before);
    expect(x() + 400).toBeLessThanOrEqual(900);
  });

  it('F-08-AC3 F-04-AC1 the Expand button is there, labelled, and follows a language change', async () => {
    const to = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await scroll(-400);
    const btn = document.querySelector<HTMLButtonElement>('.ytpp-float-expand')!;
    expect(btn.getAttribute('aria-label')).toBe(t('player.expand'));
    setLang('zh');
    p.relabel();
    expect(btn.getAttribute('aria-label')).toBe(t('player.expand'));
    btn.click();
    expect(to).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });
});
