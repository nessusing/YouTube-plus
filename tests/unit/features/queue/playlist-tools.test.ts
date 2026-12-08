// @vitest-environment happy-dom
// F-06: the two clean-up actions and what the page shows afterwards.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notify } from '@/core/notify';
import { playlistTools } from '@/features/queue/playlist-tools';
import type { Rpc } from '@/features/queue/rpc';

vi.mock('@/core/notify', () => ({ notify: vi.fn() }));

const item = (n: number, percent = 0) => ({ videoId: `v${n}`, setVideoId: `s${n}`, percent });
const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const rpc = {
  readPlaylist: vi.fn(),
  editPlaylist: vi.fn(),
  playing: vi.fn(async () => ({ videoId: 'v1' })),
  setMenu: vi.fn(async (_m: unknown) => {}),
};
const onRemoved = vi.fn();
const tools = () => playlistTools(rpc as unknown as Rpc, log, onRemoved);
const rows = () => [...document.querySelectorAll('ytd-playlist-video-renderer a')].map((a) => a.getAttribute('href'));

beforeEach(() => {
  vi.clearAllMocks();
  history.replaceState({}, '', '/playlist?list=PL1');
  document.body.innerHTML = `<ytd-playlist-video-list-renderer>${[1, 2]
    .map((n) => `<ytd-playlist-video-renderer><a id="video-title" href="https://www.youtube.com/watch?v=v${n}"></a></ytd-playlist-video-renderer>`)
    .join('')}</ytd-playlist-video-list-renderer>`;
  rpc.readPlaylist.mockResolvedValue({ exists: true, editable: true, title: 'Q', items: [item(1), item(2)] });
  rpc.editPlaylist.mockResolvedValue({ ok: true, status: 200, added: [] });
});

describe('playlist clean-up', () => {
  it('F-06-AC2 clear all removes every entry and its row, then says so', async () => {
    const t = tools();
    t.enable();
    await t.run('all', 'PL1');
    expect(rpc.editPlaylist).toHaveBeenCalledTimes(1);
    expect(onRemoved.mock.calls[0]![2]).toEqual(['s1', 's2']);
    expect(onRemoved.mock.calls[0]![3]).toEqual({ videoId: 'v1' });
    expect(rows()).toEqual([]);
    expect(notify).toHaveBeenCalledWith(expect.any(String), undefined);
    t.disable();
  });

  it('F-06-AC2 with nothing watched, nothing is edited and a notice says so', async () => {
    const t = tools();
    t.enable();
    await t.run('watched', 'PL1');
    expect(rpc.editPlaylist).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(2);
    expect(notify).toHaveBeenCalledTimes(1);
    t.disable();
  });

  it('F-05-AC15 a refused or failed removal keeps the rows and warns', async () => {
    const t = tools();
    t.enable();
    rpc.editPlaylist.mockResolvedValueOnce({ ok: false, status: 403, added: [] });
    await t.run('all', 'PL1');
    rpc.editPlaylist.mockRejectedValueOnce(new Error('timeout'));
    await t.run('all', 'PL1');
    rpc.readPlaylist.mockRejectedValueOnce(new Error('offline'));
    await t.run('all', 'PL1');
    expect(onRemoved).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(2);
    expect(vi.mocked(notify).mock.calls.map((c) => c[1])).toEqual([{ error: true }, { error: true }, { error: true }]);
    t.disable();
  });

  it('F-06-AC1 the menu items go on the page of an editable list only', async () => {
    const t = tools();
    t.enable();
    await vi.waitFor(() => expect(rpc.setMenu).toHaveBeenCalledWith({ pageList: 'PL1' }));
    rpc.setMenu.mockClear();
    rpc.readPlaylist.mockResolvedValue({ exists: true, editable: false, title: 'Theirs', items: [] });
    history.replaceState({}, '', '/playlist?list=PL2');
    document.dispatchEvent(new CustomEvent('yt-navigate-finish'));
    await vi.waitFor(() => expect(rpc.readPlaylist).toHaveBeenCalledWith('PL2'));
    await Promise.resolve();
    expect(rpc.setMenu.mock.calls).toEqual([[{ pageList: undefined }]]);
    t.disable();
  });
});
