// @vitest-environment happy-dom
// The queue's page script (F-05): takeover of "Add to queue", what it reports
// about the player and the page's own edits, and the calls it answers.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TAG, type PlayerEvent, type TakeoverState } from '@/features/queue/bridge';
import { startMainWorld } from '@/features/queue/main-world';

type Msg = Record<string, unknown> & { event?: string; id?: number };
const sent: Msg[] = [];
const tick = () => new Promise((r) => setTimeout(r, 10));

let seq = 0;
async function rpc<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
  const id = ++seq;
  // happy-dom's postMessage leaves `source` empty; the script requires its own window.
  window.dispatchEvent(new MessageEvent('message', { data: { tag: TAG, dir: 'toMain', id, method, args }, source: window as never }));
  const answer = await vi.waitFor(() => {
    const a = sent.find((m) => m.id === id);
    if (!a) throw new Error('no answer yet');
    return a;
  });
  if (!answer.ok) throw new Error(answer.error as string);
  return answer.result as T;
}
const events = (name: string) => sent.filter((m) => m.event === name);
const playerEvents = () => events('player').map((m) => m.payload as PlayerEvent);
const take = (decision: TakeoverState['decision'] = 'take') => rpc('setTakeover', { decision, label: 'Add to Mine', listId: 'PLq' });

const playing = { videoId: 'aaa', playlistId: 'PLq' as string | undefined, index: 0 };
let video: HTMLVideoElement;
let box: HTMLElement;

/** The page's fetch, before the script wraps it. */
const pageFetch = vi.fn(async () => new Response('{}', { status: 200 }));

beforeAll(async () => {
  window.fetch = pageFetch as typeof window.fetch;
  document.body.innerHTML = '<ytd-app></ytd-app><div id="movie_player"><video></video></div>';
  box = document.getElementById('movie_player')!;
  Object.assign(box, {
    getVideoData: () => ({ video_id: playing.videoId }),
    getPlaylistId: () => playing.playlistId,
    getPlaylistIndex: () => playing.index,
  });
  video = box.querySelector('video')!;
  window.addEventListener('message', (e) => {
    const d = e.data as Msg & { tag?: string; dir?: string };
    if (d?.tag === TAG && d.dir === 'toIso') sent.push(d);
  });
  startMainWorld();
  await tick();
});

beforeEach(async () => {
  box.className = '';
  await tick();
  sent.length = 0;
});

/** The video is at `t` of `duration` and says so. */
async function at(t: number, duration = 300, type: 'timeupdate' | 'ended' = 'timeupdate') {
  Object.defineProperty(video, 'currentTime', { configurable: true, value: t });
  Object.defineProperty(video, 'duration', { configurable: true, value: duration });
  video.dispatchEvent(new Event(type));
  await tick();
}
async function now(videoId: string, t = 1, playlistId: string | undefined = 'PLq') {
  Object.assign(playing, { videoId, playlistId });
  await at(t);
}

const queueAction = (cmd: Record<string, unknown>) => {
  const reached = vi.fn();
  document.body.addEventListener('yt-action', reached, { once: true });
  document.body.dispatchEvent(new CustomEvent('yt-action', { bubbles: true, detail: { actionName: 'yt-add-to-playlist-command', args: [{ addToPlaylistCommand: cmd }] } }));
  document.body.removeEventListener('yt-action', reached);
  return reached;
};
const ADD = { listType: 'PLAYLIST_EDIT_LIST_TYPE_QUEUE', videoId: 'zzz' };

describe('Add to queue', () => {
  it('F-05-AC5 taking over: the page never gets the action, we get the video', async () => {
    await take();
    const page = queueAction(ADD);
    await tick();
    expect(page).not.toHaveBeenCalled();
    expect(events('add')).toMatchObject([{ videoIds: ['zzz'] }]);
  });

  it('F-05-AC4 not taking over: left to YouTube; with the list unusable, we also hear of it', async () => {
    await take('native');
    expect(queueAction(ADD)).toHaveBeenCalled();
    await tick();
    expect(events('add')).toHaveLength(0);
    expect(events('nativeAdd')).toHaveLength(0);
    await take('notEditable');
    expect(queueAction(ADD)).toHaveBeenCalled();
    await tick();
    expect(events('nativeAdd')).toHaveLength(1);
  });

  it('F-05-AC15 an Add to queue with no video in it is left to YouTube and logged', async () => {
    await take();
    expect(queueAction({ listType: ADD.listType })).toHaveBeenCalled();
    await tick();
    expect(events('add')).toHaveLength(0);
    expect(events('warn')).toHaveLength(1);
  });
});

describe('what it reports about the player', () => {
  it('F-05-AC10 under 10 s left: "near", once', async () => {
    await now('near1', 100);
    await at(295);
    await at(296);
    expect(playerEvents().filter((e) => e.type === 'near')).toMatchObject([{ videoId: 'near1', playlistId: 'PLq', index: 0, currentTime: 295, duration: 300 }]);
  });

  it('F-05-AC10 another video: how the last one was left, and where to', async () => {
    await now('left1', 120);
    await now('left2', 1, 'PLother');
    expect(playerEvents()).toContainEqual(expect.objectContaining({ type: 'left', videoId: 'left1', currentTime: 120, toPlaylistId: 'PLother' }));
  });

  it('F-05-AC10 an ad is not the video: its last seconds and its end say nothing', async () => {
    await now('ad1', 40);
    sent.length = 0;
    box.className = 'ad-showing';
    await at(14, 15);
    await at(15, 15, 'ended');
    expect(playerEvents()).toEqual([]);
    box.className = '';
    await at(41);
    expect(playerEvents()).toEqual([]);
    await at(300, 300, 'ended');
    expect(playerEvents()).toMatchObject([{ type: 'ended', videoId: 'ad1' }]);
  });

  it('F-10-AC3 on loop it is not "near"; wrapping round marks it looped', async () => {
    video.loop = true;
    await now('loop1', 299.5);
    await at(0.2);
    expect(playerEvents().filter((e) => e.type === 'near')).toEqual([]);
    video.loop = false;
    await now('loop2', 1);
    expect(playerEvents()).toContainEqual(expect.objectContaining({ type: 'left', videoId: 'loop1', looped: true, toPlaylistId: 'PLq' }));
  });

  it('F-05-AC10 closing the tab mid-video reports where it was', async () => {
    await now('close1', 50);
    sent.length = 0;
    window.dispatchEvent(new Event('pagehide'));
    await tick();
    expect(playerEvents()).toMatchObject([{ type: 'left', videoId: 'close1', currentTime: 50 }]);
  });
});

describe('the page edits a list itself', () => {
  const EDIT = '/youtubei/v1/browse/edit_playlist';
  const body = { playlistId: 'PLq', actions: [{ action: 'ACTION_REMOVE_VIDEO', setVideoId: 'S1' }] };

  it('F-05-AC13 a successful edit_playlist is reported', async () => {
    await window.fetch(EDIT, { method: 'POST', body: JSON.stringify(body) });
    await vi.waitFor(() => expect(events('edited')).toMatchObject([{ edit: { playlistId: 'PLq', gone: ['S1'] } }]));
  });

  it('F-05-AC13 a refused one, and a reorder, are not', async () => {
    pageFetch.mockResolvedValueOnce(new Response('{}', { status: 400 }));
    await window.fetch(EDIT, { method: 'POST', body: JSON.stringify(body) });
    await window.fetch(EDIT, { method: 'POST', body: JSON.stringify({ playlistId: 'PLq', actions: [{ action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId: 'S1' }] }) });
    await tick();
    await tick();
    expect(events('edited')).toHaveLength(0);
  });
});

describe('calls from the isolated side', () => {
  it('F-05-AC9 playing() says what is on', async () => {
    Object.assign(playing, { videoId: 'ppp', playlistId: 'PLq', index: 3 });
    expect(await rpc('playing')).toEqual({ videoId: 'ppp', playlistId: 'PLq', index: 3 });
    Object.assign(playing, { playlistId: undefined, index: -1 });
    expect(await rpc('playing')).toEqual({ videoId: 'ppp', playlistId: undefined, index: undefined });
  });

  it('F-05-AC9 playVideo navigates inside the list', async () => {
    const nav = vi.fn((e: Event) => (e as CustomEvent).detail.endpoint);
    const app = document.querySelector('ytd-app')!;
    app.addEventListener('yt-navigate', nav);
    app.addEventListener('yt-navigate', () => document.dispatchEvent(new Event('yt-navigate-start')), { once: true });
    await rpc('playVideo', 'vid1', 'PLq');
    app.removeEventListener('yt-navigate', nav);
    expect(nav.mock.results[0]!.value).toMatchObject({
      commandMetadata: { webCommandMetadata: { url: '/watch?v=vid1&list=PLq' } },
      watchEndpoint: { videoId: 'vid1', playlistId: 'PLq' },
    });
  });

  it('F-05-AC12 playNext in the miniplayer stays there, through the player\'s own list', async () => {
    const app = document.querySelector('ytd-app')!;
    app.setAttribute('miniplayer-is-active', '');
    const playVideoAt = vi.fn((i: number) => { playing.videoId = ['x', 'y'][i]!; });
    Object.assign(box, { playVideoAt, getPlaylist: () => ['x', 'y'] });
    Object.assign(playing, { videoId: 'x', playlistId: 'PLq', index: 0 });
    expect(await rpc('playNext', 'y', 'PLq')).toBe('mini');
    expect(playVideoAt).toHaveBeenCalledWith(1);
    app.removeAttribute('miniplayer-is-active');
  });

  it('F-05-AC13 during an ad the panel is left alone', async () => {
    box.className = 'ad-showing';
    expect(await rpc('syncList', 'PLq', undefined, true)).toEqual({ how: 'none' });
  });

  it('F-05-AC3 health, and an unknown method is an error', async () => {
    expect(await rpc('health')).toMatchObject({ app: true, takeover: true });
    await expect(rpc('nope')).rejects.toThrow('unknown method nope');
  });
});

describe('the takeover stopped working', () => {
  const popup = () => document.querySelector('ytd-popup-container') ?? document.body.appendChild(document.createElement('ytd-popup-container'));
  /** An old-style menu item for Add to queue, relabelled by us. */
  async function menuItem() {
    const el = document.createElement('ytd-menu-service-item-renderer');
    Object.assign(el, { data: { icon: { iconType: 'ADD_TO_QUEUE_TAIL' }, serviceEndpoint: { signal: 'CHANGED' } } });
    el.append(document.createElement('yt-formatted-string'));
    popup().replaceChildren(el);
    await take();
    return el;
  }
  /** Click, then let the three seconds pass. */
  async function clickAndWait(el: Element, meanwhile: () => void = () => {}) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    meanwhile();
    await vi.advanceTimersByTimeAsync(3100);
    vi.useRealTimers();
    await tick();
  }

  it('F-17-AC1 a relabelled item was clicked and no Add to queue came: reported, with the menu and its command', async () => {
    await clickAndWait(await menuItem());
    expect(events('takeoverFailed')).toMatchObject([{ menu: 'menu', command: expect.stringContaining('CHANGED') }]);
  });

  it('F-17-AC1 a new-style menu item: the same, with its command', async () => {
    popup().innerHTML = '<yt-sheet-view-model><yt-list-item-view-model><button role="menuitem"><span class="ytListItemViewModelTitle">Add to queue</span></button></yt-list-item-view-model></yt-sheet-view-model>';
    const entry = { listItemViewModel: { title: { content: 'Add to queue' }, leadingImage: { sources: [{ clientResource: { imageName: 'ADD_TO_QUEUE_TAIL' } }] }, rendererContext: { signal: 'CHANGED' } } };
    Object.assign(document.querySelector('yt-sheet-view-model')!, { componentProps: { data: { listItems: [entry] } } });
    await take();
    const button = document.querySelector('yt-list-item-view-model button')!;
    expect(button.textContent).not.toBe('Add to queue');
    await clickAndWait(button);
    expect(events('takeoverFailed')).toMatchObject([{ menu: 'sheet', command: expect.stringContaining('CHANGED') }]);
  });

  it('F-17-AC1 an old-style thumbnail button: the same, unless it has been added already', async () => {
    const el = document.body.appendChild(document.createElement('ytd-thumbnail-overlay-toggle-button-renderer'));
    const data = { untoggledIcon: { iconType: 'ADD_TO_QUEUE_TAIL' }, untoggledTooltip: 'Add to queue', isToggled: false };
    Object.assign(el, { data });
    await take();
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await clickAndWait(el);
    expect(events('takeoverFailed')).toMatchObject([{ menu: 'thumbnail button' }]);
    Object.assign(el, { data: { ...data, isToggled: true } });
    await clickAndWait(el);
    expect(events('takeoverFailed')).toHaveLength(1);
    el.remove();
  });

  it('F-17-AC1 an Add to queue with no video in it is reported at once, and once', async () => {
    const empty = () => queueAction({ listType: ADD.listType });
    (await menuItem()).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    empty();
    await tick(); // well under the three seconds
    expect(events('takeoverFailed')).toHaveLength(1);
    sent.length = 0;
    await clickAndWait(await menuItem(), empty);
    expect(events('takeoverFailed')).toHaveLength(1);
  });

  it('F-17-AC3 the action came: nothing to report', async () => {
    await clickAndWait(await menuItem(), () => queueAction(ADD));
    expect(events('takeoverFailed')).toHaveLength(0);
  });

  it('F-17-AC3 an item that is not ours, or ours once we stop taking over, is not watched', async () => {
    const el = await menuItem();
    await take('native');
    await clickAndWait(el);
    await clickAndWait(popup());
    expect(events('takeoverFailed')).toHaveLength(0);
  });

  it('F-17-AC3 the thumbnail button under the miniplayer with YouTube\'s own queue on goes there by design', async () => {
    const vm = document.body.appendChild(document.createElement('toggle-button-view-model'));
    Object.assign(vm, { data: { defaultButtonViewModel: { buttonViewModel: { iconName: 'ADD_TO_QUEUE_TAIL' } } } });
    const btn = vm.appendChild(document.createElement('button'));
    await take();
    btn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const app = document.querySelector('ytd-app')!;
    app.setAttribute('miniplayer-is-active', '');
    Object.assign(playing, { playlistId: 'TLPQabc' });
    await clickAndWait(btn);
    expect(events('takeoverFailed')).toHaveLength(0);
    app.removeAttribute('miniplayer-is-active');
    await clickAndWait(btn);
    expect(events('takeoverFailed')).toMatchObject([{ menu: 'thumbnail button' }]);
    btn.setAttribute('aria-pressed', 'true');
    sent.length = 0;
    await clickAndWait(btn);
    expect(events('takeoverFailed')).toHaveLength(0);
    vm.remove();
  });
});
