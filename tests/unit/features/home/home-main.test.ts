// @vitest-environment happy-dom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_ATTR, HOME_GUIDE_ATTR } from '@/features/home/home-core';
import { startHomeMain } from '@/features/home/home-main';

const html = document.documentElement;
const youtubeToggle = vi.fn();
type Drawer = HTMLElement & { persistent: boolean; opened: boolean };
let drawer: Drawer;
const burger = () => document.getElementById('guide-button')!.click();

beforeAll(() => {
  vi.useFakeTimers();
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
});
