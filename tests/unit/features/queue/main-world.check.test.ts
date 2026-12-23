// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { TAG } from '@/features/queue/bridge';
import { startMainWorld } from '@/features/queue/main-world';

const sent: Record<string, unknown>[] = [];
const checks = () => sent.filter((m) => m.event === 'checked');
const call = (method: string, ...args: unknown[]) =>
  window.dispatchEvent(new MessageEvent('message', { data: { tag: TAG, dir: 'toMain', id: 1, method, args }, source: window as never }));

describe('the check on entering the takeover', () => {
  it('F-17-AC4 F-17-AC5 waits for late objects, then lists what is missing, once per tab', async () => {
    vi.useFakeTimers();
    vi.spyOn(window, 'postMessage').mockImplementation((m: unknown) => void sent.push(m as Record<string, unknown>));
    document.body.innerHTML = '<ytd-app></ytd-app>';
    startMainWorld();
    call('setTakeover', { decision: 'take', label: 'x', listId: 'PLq' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(checks()).toHaveLength(0);
    const pm = document.body.appendChild(document.createElement('yt-playlist-manager'));
    Object.assign(pm, { getPlaylistData: () => ({}), setPlaylistData: () => {} });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(checks()).toMatchObject([{
      missing: ['yt-playlist-manager.setAutoplayRenderer', 'yt-playlist-manager.setPlayerPlaybackControlData'],
      absent: ['#movie_player'],
    }]);
    call('setTakeover', { decision: 'take', label: 'x', listId: 'PLq' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(checks()).toHaveLength(1);
    // On to a watch page: the player the home page did not have is looked at too, once.
    document.body.insertAdjacentHTML('beforeend', '<div id="movie_player"></div>');
    Object.assign(document.getElementById('movie_player')!, { getPlaylist: () => [], getPlaylistId: () => '' });
    for (let i = 0; i < 2; i++) {
      document.dispatchEvent(new Event('yt-navigate-finish'));
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(checks().slice(1)).toMatchObject([{ missing: ['#movie_player.playVideoAt'], absent: [] }]);
    vi.useRealTimers();
  });
});
