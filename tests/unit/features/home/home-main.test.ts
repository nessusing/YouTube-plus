// @vitest-environment happy-dom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_ATTR, HOME_GUIDE_ATTR, HOME_SOUND_ATTR } from '@/features/home/home-core';
import { startHomeMain } from '@/features/home/home-main';

const html = document.documentElement;
const app = document.createElement('ytd-app');
const youtubeToggle = vi.fn();
type Drawer = HTMLElement & { persistent: boolean; opened: boolean };
let drawer: Drawer;
const burger = () => document.getElementById('guide-button')!.click();

beforeAll(() => {
  vi.useFakeTimers();
  html.append(app);
  startHomeMain();
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  document.body.innerHTML = '<ytd-browse page-subtype="home"></ytd-browse><button id="guide-button"></button><tp-yt-app-drawer id="guide"></tp-yt-app-drawer>';
  drawer = document.querySelector('tp-yt-app-drawer') as Drawer;
  drawer.persistent = true;
  drawer.opened = true;
  youtubeToggle.mockReset();
  document.getElementById('guide-button')!.addEventListener('click', youtubeToggle);
  html.setAttribute(HOME_ATTR, '');
  html.setAttribute(HOME_GUIDE_ATTR, '');
});

describe('home page script', () => {
  it('F-26-AC8 ☰ pulls the guide out as a drawer, and leaving gives it back', () => {
    burger();
    expect(youtubeToggle).not.toHaveBeenCalled();
    expect(drawer).toMatchObject({ persistent: false, opened: true });
    burger();
    expect(drawer.opened).toBe(false);
    document.dispatchEvent(new CustomEvent('yt-navigate-start'));
    expect(drawer).toMatchObject({ persistent: true, opened: true });
  });

  it('F-26-AC2 other pages and the setting off keep YouTube’s own ☰', () => {
    document.querySelector('ytd-browse')!.setAttribute('page-subtype', 'subscriptions');
    burger();
    document.querySelector('ytd-browse')!.setAttribute('page-subtype', 'home');
    html.removeAttribute(HOME_GUIDE_ATTR);
    burger();
    expect(youtubeToggle).toHaveBeenCalledTimes(2);
    expect(drawer).toMatchObject({ persistent: true, opened: true });
  });

  it('F-26-AC10 a preview heard but not seen is paused on every page, only while the setting is on', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="video-preview"><ytd-video-preview><div id="inline-preview-player"></div></ytd-video-preview></div>');
    document.querySelector('ytd-browse')!.setAttribute('hidden', '');
    const pauseVideo = vi.fn();
    Object.assign(document.getElementById('inline-preview-player')!, { getPlayerState: () => 1, isMuted: () => false, getVideoData: () => ({ video_id: 'a' }), pauseVideo });
    html.removeAttribute(HOME_ATTR);
    vi.advanceTimersByTime(3000);
    expect(pauseVideo).not.toHaveBeenCalled();
    html.setAttribute(HOME_ATTR, '');
    vi.advanceTimersByTime(1000);
    expect(pauseVideo).toHaveBeenCalled();
  });

  it('F-26-AC10 the miniplayer closed: the preview under the mouse stays muted until the mouse moves', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="video-preview"><ytd-video-preview class="ytdVideoPreviewActive"><div id="inline-preview-player"></div></ytd-video-preview></div>');
    document.querySelector('ytd-video-preview')!.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
    let muted = true;
    Object.assign(document.getElementById('inline-preview-player')!, {
      getPlayerState: () => 1, isMuted: () => muted, getVideoData: () => ({ video_id: 'b' }), getCurrentTime: () => 1, unMute: () => { muted = false; },
    });
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
    html.setAttribute(HOME_SOUND_ATTR, '');
    const move = (x: number) => window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: 100 }));
    app.setAttribute('miniplayer-is-active', '');
    await Promise.resolve();
    move(100);
    app.removeAttribute('miniplayer-is-active');
    await Promise.resolve();
    vi.advanceTimersByTime(2000);
    expect(muted).toBe(true);
    move(140);
    vi.advanceTimersByTime(500);
    expect(muted).toBe(false);
    vi.unstubAllGlobals();
  });
});
