// @vitest-environment happy-dom
// The danmaku page script and the content script's client for it, talking to
// each other with InnerTube stubbed (F-12-AC4, F-21).
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startDanmakuMain } from '@/features/danmaku/main-world';
import { connectMain, type MainRpc } from '@/features/danmaku/rpc';
import { TimelineStrip } from '@/features/danmaku/timeline-strip';
import { call } from '@/features/queue/innertube';

vi.mock('@/features/queue/innertube', () => ({ call: vi.fn() }));
const innertube = vi.mocked(call);

let rpc: MainRpc;

beforeAll(() => {
  // happy-dom's postMessage leaves `source` empty; both sides require their own window.
  vi.spyOn(window, 'postMessage').mockImplementation(((data: unknown) => {
    setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data, source: window as never })), 0);
  }) as typeof window.postMessage);
  vi.stubGlobal('ytcfg', { get: () => ({ client: { clientName: 'WEB', hl: 'zh-CN' } }) });
  document.body.innerHTML = '<div id="movie_player"></div>';
  startDanmakuMain();
  rpc = connectMain(200);
});
// Braces: a function returned from beforeEach is run as cleanup, and a mock is a function.
beforeEach(() => {
  innertube.mockReset();
});

describe('what the page script answers', () => {
  it('F-12-AC4 comments are asked for in English, without signing', async () => {
    innertube.mockResolvedValue({});
    await rpc.watch('vid');
    expect(innertube).toHaveBeenCalledWith('next', { videoId: 'vid', context: { client: { clientName: 'WEB', hl: 'en' } } }, { anonymous: true });
    await expect(rpc.page('tok', 'vid')).resolves.toMatchObject({ comments: [] });
    expect(innertube.mock.calls.at(-1)![1]).toMatchObject({ continuation: 'tok' });
  });

  it('F-12-AC2 the player\'s own video, with whether it is live', async () => {
    await expect(rpc.video()).resolves.toBeUndefined();
    Object.assign(document.getElementById('movie_player')!, {
      getPlayerResponse: () => ({ videoDetails: { videoId: 'v', title: 'T', lengthSeconds: '61', isLiveContent: true } }),
    });
    await expect(rpc.video()).resolves.toEqual({ videoId: 'v', title: 'T', duration: 61, live: true });
  });

  it('F-21-AC8 no comments section means comments are off', async () => {
    innertube.mockResolvedValue({});
    await expect(rpc.composer('vid')).resolves.toEqual({ blocked: 'comments-off' });
  });

  it('F-21-AC9 YouTube\'s failure message comes back as the error', async () => {
    innertube.mockImplementation(async () => { throw new Error('comment/create_comment: HTTP 401'); });
    await expect(rpc.post('P', 'hi')).rejects.toThrow('HTTP 401');
    expect(innertube).toHaveBeenCalledWith('comment/create_comment', { createCommentParams: 'P', commentText: 'hi' });
  });

  it('F-21-AC6 wake() wakes the control bar', async () => {
    const wakeUpControls = vi.fn();
    Object.assign(document.getElementById('movie_player')!, { wakeUpControls });
    await rpc.wake();
    expect(wakeUpControls).toHaveBeenCalled();
  });
});

describe('the settings page\'s timeline', () => {
  const slot = (start: number, row = 0) => ({ start, row, kind: 'local' as const, items: [{ id: 'c', text: 'hello', author: '@a', likes: 0, replies: 0, ageDays: 0, stamps: [], images: [], hasLink: false }], durs: [5], extra: 0 });

  it('F-12-AC19 a block per comment; hovering reads it out, clicking seeks into it', () => {
    const seek = vi.fn();
    const strip = new TimelineStrip(seek);
    strip.set([slot(10), slot(40, 1)], 100, 2, [{ start: 0, dur: 50, score: 1 }]);
    const blocks = strip.el.querySelectorAll<HTMLElement>('.dm-block');
    expect([...blocks].map((b) => b.style.left)).toEqual(['10%', '40%']);
    blocks[0]!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    expect(strip.el.querySelector('.dm-strip-read')!.textContent).toContain('hello');
    blocks[1]!.click();
    expect(seek).toHaveBeenCalledWith(40.5);
    strip.at(25);
    expect(strip.el.querySelector<HTMLElement>('.dm-strip-head')!.style.left).toBe('25%');
  });
});
