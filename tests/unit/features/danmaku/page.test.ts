// @vitest-environment happy-dom
// The danmaku content script on a watch page (F-12, F-21), with the page
// script's side faked.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLang, t } from '@/core/i18n';
import { saveSettings, withDefaults, type Settings } from '@/core/settings';
import { DANMAKU_CACHE_PREFIX } from '@/core/storage-usage';
import { startDanmaku } from '@/features/danmaku';
import { playerToShow } from '@/features/danmaku/overlay';
import { toasts } from '../../../support/toasts';
import { comment } from './helpers';

vi.mock('@/core/notify', () => import('../../../support/toasts'));

const rpc = vi.hoisted(() => ({
  video: vi.fn(), watch: vi.fn(), page: vi.fn(), composer: vi.fn(), post: vi.fn(), wake: vi.fn(async () => {}),
}));
vi.mock('@/features/danmaku/rpc', () => ({ connectMain: () => rpc }));

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const btn = () => document.querySelector<HTMLButtonElement>('.ytpp-dm-btn');
const input = () => document.querySelector<HTMLInputElement>('.ytpp-dm-say input');
let settings: Settings;
const change = async (mut: (s: Settings) => void) => {
  mut(settings);
  await saveSettings(settings);
  await tick();
};
const goto = async (v: string) => {
  history.pushState(null, '', `/watch?v=${v}`);
  document.dispatchEvent(new Event('yt-navigate-finish'));
  await tick();
};
const videoNow = (videoId: string, over: object = {}) => rpc.video.mockResolvedValue({ videoId, title: 'T', duration: 600, live: false, ...over });

beforeAll(async () => {
  fakeBrowser.reset();
  setLang('en');
  Object.assign(fakeBrowser.storage.local, { getKeys: async () => Object.keys(await fakeBrowser.storage.local.get(null)), getBytesInUse: async () => 0 });
  history.replaceState(null, '', '/watch?v=video000001');
  document.body.innerHTML = `
    <div id="movie_player"><video></video><div class="ytp-chrome-controls">
      <div class="ytp-left-controls"></div>
      <div class="ytp-right-controls"><button class="ytp-subtitles-button"></button></div>
    </div></div>`;
  Object.defineProperty(document.querySelector('.ytp-left-controls')!, 'clientWidth', { configurable: true, value: 600 });
  settings = withDefaults(undefined);
  settings.lang = 'en';
  await saveSettings(settings);
  await startDanmaku();
});

beforeEach(() => {
  toasts.length = 0;
  for (const f of [rpc.watch, rpc.page, rpc.composer, rpc.post]) f.mockReset();
  rpc.watch.mockResolvedValue({ token: 't', heatmap: [] });
  rpc.page.mockResolvedValue({ comments: [comment('0:10 a comment long enough', { id: 'c1' })], total: 1 });
  rpc.composer.mockResolvedValue({ params: 'P' });
});

describe('the feature switch and the button', () => {
  it('F-12-AC1 off by default: no button, nothing fetched', async () => {
    await tick();
    expect(btn()).toBeNull();
    expect(rpc.video).not.toHaveBeenCalled();
  });

  it('F-12-AC1 F-12-AC4 on: the button sits before captions and the video\'s comments are fetched', async () => {
    videoNow('video000001');
    await change((s) => { s.features.danmaku = true; });
    await vi.waitFor(() => expect(rpc.page).toHaveBeenCalled());
    expect(document.querySelector('.ytp-right-controls')!.firstElementChild).toBe(btn());
    expect(btn()!.getAttribute('aria-pressed')).toBe('true');
    expect(input()).not.toBeNull();
  });

  it('F-12-AC1 the button turns it off for every video, and that is remembered', async () => {
    btn()!.click();
    await vi.waitFor(() => expect(btn()!.getAttribute('aria-pressed')).toBe('false'));
    expect(input()).toBeNull();
    videoNow('video000002');
    await goto('video000002');
    expect(rpc.watch).not.toHaveBeenCalled();
    btn()!.click();
    await vi.waitFor(() => expect(rpc.watch).toHaveBeenCalledWith('video000002'));
  });

  it('F-12-AC2 a live video: the button is dimmed and nothing is fetched', async () => {
    videoNow('live0000001', { live: true });
    await goto('live0000001');
    expect(btn()!.hasAttribute('data-dim')).toBe(true);
    expect(btn()!.getAttribute('aria-label')).toBe(t('dm.tip.on'));
    expect(input()!.disabled).toBe(true);
    expect(rpc.watch).not.toHaveBeenCalled();
  });
});

describe('posting', () => {
  const send = async (text: string) => {
    input()!.value = text;
    input()!.dispatchEvent(new Event('input'));
    document.querySelector<HTMLButtonElement>('.ytpp-dm-say .send')!.click();
    await tick();
  };

  it('F-21-AC8 comments turned off: the input says so', async () => {
    rpc.composer.mockResolvedValue({ blocked: 'comments-off' });
    videoNow('video000003');
    await goto('video000003');
    expect(input()!.placeholder).toBe(t('dm.say.commentsOff'));
  });

  it('F-21-AC9 a failed post: a notice with YouTube\'s message, the text stays', async () => {
    rpc.post.mockRejectedValue(new Error('Comment failed to post.'));
    videoNow('video000004');
    await goto('video000004');
    await send('hello');
    expect(toasts).toEqual([expect.objectContaining({ error: true, text: t('dm.say.failed', { e: 'Comment failed to post.' }) })]);
    expect(input()!.value).toBe('hello');
  });

  it('F-21-AC1 F-21-AC3 F-21-AC4 posted with the moment, kept in this video\'s cache, counted', async () => {
    rpc.post.mockResolvedValue({ id: 'new1', author: '@me' });
    videoNow('video000005');
    await goto('video000005');
    await send('hello');
    expect(rpc.post).toHaveBeenCalledWith('P', '0:00 hello');
    const key = `${DANMAKU_CACHE_PREFIX}video000005`;
    const entry = (await fakeBrowser.storage.local.get(key))[key] as { mine: { id: string }[] };
    expect(entry.mine.map((c) => c.id)).toEqual(['new1']);
    expect((await fakeBrowser.storage.local.get('danmaku/sent'))['danmaku/sent']).toHaveLength(1);
  });

  it('F-12-AC1 turning the feature off takes the button and input away', async () => {
    await change((s) => { s.features.danmaku = false; });
    expect(btn()).toBeNull();
    expect(input()).toBeNull();
  });
});

describe('settings changed on a live video', () => {
  it('F-21-AC1 what is being typed stays', async () => {
    videoNow('live0000002', { live: true });
    await change((s) => { s.features.danmaku = true; s.danmaku.active = true; });
    await goto('live0000002');
    await vi.waitFor(() => expect(input()).not.toBeNull());
    input()!.value = 'half a sentence';
    await change((s) => { s.danmaku.debug = !s.danmaku.debug; });
    expect(input()!.value).toBe('half a sentence');
  });
});

describe('where cards may show', () => {
  it('F-12-AC2 the watch page only: not popped out, not in the miniplayer, not during an ad', () => {
    history.pushState(null, '', '/watch?v=video000001');
    const player = document.querySelector('#movie_player')!;
    expect(playerToShow()).toBe(player);
    document.documentElement.setAttribute('data-ytpp-pip', '');
    expect(playerToShow()).toBeNull();
    document.documentElement.removeAttribute('data-ytpp-pip');
    for (const cls of ['ad-showing', 'ytp-player-minimized']) {
      player.classList.add(cls);
      expect(playerToShow()).toBeNull();
      player.classList.remove(cls);
    }
    const app = document.body.appendChild(document.createElement('ytd-app'));
    app.setAttribute('miniplayer-is-active', '');
    expect(playerToShow()).toBeNull();
    app.remove();
    history.pushState(null, '', '/');
    expect(playerToShow()).toBeNull();
  });
});
